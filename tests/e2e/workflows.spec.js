import { expect, test } from '@playwright/test'

const apiBase = 'http://127.0.0.1:8002/api/v1'
const employee = { id: 21, username: '12345', name: 'E2E Employee', role: 'employee' }

function futureDate() {
  const date = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000)
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

async function mockEmployeeApi(page, {
  bookings = [],
  onCancel = () => {},
  preferredLocation = '',
  hierarchy = [{
    id: 1,
    name: 'E2E Office',
    floors: [{
      id: 2,
      name: 'Floor 1',
      bays: [{
        id: 3,
        name: 'Open Area',
        workspaces: [{
          id: 4,
          name: 'E2E Desk',
          type: 'desk',
          capacity: 1
        }]
      }]
    }]
  }]
} = {}) {
  let savedPreferences = {
    preferred_type: null,
    preferred_location: preferredLocation || null,
    preferred_facilities: '',
    quiet_preference: false
  }
  await page.route(`${apiBase}/**`, async (route) => {
    const request = route.request()
    const path = new URL(request.url()).pathname.replace('/api/v1', '')

    if (path === '/auth/login' && request.method() === 'POST') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ access_token: 'e2e-session-token', user: employee })
      })
      return
    }
    if (path === '/auth/me' && request.method() === 'GET') {
      await route.fulfill({ json: employee })
      return
    }
    if (path === '/bookings' && request.method() === 'GET') {
      await route.fulfill({ json: bookings })
      return
    }
    if (path === '/locations/hierarchy' && request.method() === 'GET') {
      await route.fulfill({ json: hierarchy })
      return
    }
    if (path === '/preferences' && request.method() === 'GET') {
      await route.fulfill({ json: savedPreferences })
      return
    }
    if (path === '/preferences' && request.method() === 'PUT') {
      const preferences = request.postDataJSON()
      savedPreferences = {
        id: 1,
        user_id: employee.id,
        preferred_type: preferences.preferred_type,
        preferred_location: preferences.preferred_location,
        preferred_facilities: (preferences.preferred_facilities || []).join(','),
        quiet_preference: Boolean(preferences.quiet_preference)
      }
      await route.fulfill({ json: savedPreferences })
      return
    }
    if (path === '/feedback/me' && request.method() === 'GET') {
      await route.fulfill({ json: { submitted: false, submitted_at: null } })
      return
    }
    if (path === '/feedback' && request.method() === 'POST') {
      await route.fulfill({
        status: 201,
        json: { submitted: true, message: 'Thank you. Your voluntary feedback has been recorded.' }
      })
      return
    }
    if (path.startsWith('/bookings/') && request.method() === 'DELETE') {
      onCancel(path)
      await route.fulfill({ json: { id: 901, status: 'cancelled' } })
      return
    }

    await route.fulfill({
      status: 404,
      contentType: 'application/json',
      body: JSON.stringify({ detail: `Unexpected E2E API request: ${request.method()} ${path}` })
    })
  })
}

test('employee signs in and reaches My Bookings', async ({ page }) => {
  await mockEmployeeApi(page)
  await page.goto('/login.html?next=%2Fmy-bookings.html')

  await page.getByLabel('Emp ID').fill(employee.username)
  await page.getByLabel('Password').fill('TestPass123!')
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()

  await expect(page).toHaveURL(/\/my-bookings\.html$/)
  await expect(page.getByRole('heading', { name: 'My Bookings' })).toBeVisible()
  await expect(page.getByRole('heading', { name: 'Share your experience' })).toBeVisible()
})

test('employee cancels a server booking from My Bookings', async ({ page }) => {
  const bookingDate = futureDate()
  let cancelledPath = ''
  await mockEmployeeApi(page, {
    bookings: [{
      id: 901,
      workspace_id: 4,
      booking_date: bookingDate,
      start_time: '09:00:00',
      end_time: '10:00:00',
      status: 'confirmed',
      lunch: false,
      snacks: false
    }],
    onCancel: (path) => { cancelledPath = path }
  })
  await page.addInitScript((user) => {
    sessionStorage.setItem('flexdesk_token', 'e2e-session-token')
    sessionStorage.setItem('flexdesk_user', JSON.stringify(user))
  }, employee)

  await page.goto('/my-bookings.html')
  await expect(page.getByText('E2E Desk', { exact: true }).first()).toBeVisible()
  await page.getByRole('button', { name: 'Cancel booking' }).click()

  await page.getByRole('tab', { name: 'History' }).click()
  await expect(page.locator('.booking-status')).toHaveText('Cancelled')
  expect(cancelledPath).toBe('/bookings/901')
})

test('employee submits the voluntary feedback survey with consent', async ({ page }) => {
  await mockEmployeeApi(page)
  await page.addInitScript((user) => {
    sessionStorage.setItem('flexdesk_token', 'e2e-session-token')
    sessionStorage.setItem('flexdesk_user', JSON.stringify(user))
  }, employee)

  await page.goto('/my-bookings.html')
  await page.getByLabel('Overall, how satisfied are you with FLEXDESK?').selectOption('4')
  await page.getByLabel('How easy was it to complete what you came to do?').selectOption('5')
  await page.getByLabel('Were you able to complete your intended task?').selectOption('yes')
  await page.getByLabel(/I agree to share these answers/).check()
  await page.getByRole('button', { name: 'Submit feedback' }).click()

  await expect(page.getByText('Thank you. Your voluntary feedback has been recorded.')).toBeVisible()
})

test('employee saves a preferred location and new bookings preselect it', async ({ page }) => {
  const hierarchy = [{
    id: 1,
    name: 'Bengaluru',
    floors: [
      { id: 11, name: 'Hebbal - 6th floor', bays: [{ id: 111, name: 'Open Area', workspaces: [] }] },
      { id: 12, name: 'Prestige Shantiniketan-12th floor', bays: [{ id: 121, name: 'Open Area', workspaces: [] }] },
      { id: 13, name: 'Pritech Park-5th floor', bays: [{ id: 131, name: 'Open Area', workspaces: [] }] }
    ]
  }]
  await mockEmployeeApi(page, { hierarchy })
  await page.addInitScript((user) => {
    sessionStorage.setItem('flexdesk_token', 'e2e-session-token')
    sessionStorage.setItem('flexdesk_user', JSON.stringify(user))
  }, employee)

  await page.goto('/availability-floor-map.html')
  await page.getByRole('button', { name: 'My preference' }).click()
  const preferencePanel = page.locator('#myPreferencePanel')
  const preferredLocation = preferencePanel.getByLabel('Preferred location')
  await expect(preferredLocation).toBeVisible()
  await expect(preferencePanel.locator('select')).toHaveCount(1)
  await preferredLocation.selectOption('Bengaluru')
  await preferencePanel.getByRole('button', { name: 'Save preference' }).click()
  await expect(page.locator('#preferredLocationStatus')).toContainText('Bengaluru saved')

  const locationSearch = page.locator('#locationSearch')
  await expect(locationSearch).toHaveValue('Bengaluru')
  await expect(page.locator('#floorSelect')).toBeEnabled()
  await expect(page.locator('#floorSelect option')).toContainText(['Pritech Park-5th floor'])

  await locationSearch.fill('Chennai- Olympia Pinnacle')
  await expect(locationSearch).toHaveValue('Chennai- Olympia Pinnacle')
  await page.reload()
  await expect(locationSearch).toHaveValue('Bengaluru')
})
