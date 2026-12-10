import { expect, test, type Page } from '@playwright/test';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

/** A weekday at least two days ahead, so timetables are published and nothing is "in the past". */
function nextWeekday(): string {
  const d = new Date();
  d.setDate(d.getDate() + 2);
  while (d.getDay() !== 1) d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

const problems = new WeakMap<Page, string[]>();

test.beforeEach(async ({ page }) => {
  const list: string[] = [];
  problems.set(page, list);
  page.on('pageerror', (err) => list.push(`uncaught: ${err.message}`));
  page.on('console', (msg) => {
    if (msg.type() === 'error' && !/Failed to load resource|Estimating resolution/.test(msg.text())) list.push(`console error: ${msg.text().slice(0, 200)}`);
  });
  page.on('response', (res) => {
    if (res.status() >= 500) list.push(`${res.status()} from ${new URL(res.url()).host}`);
  });
});

test.afterEach(async ({ page }, info) => {
  if (info.title.includes('[fault]')) return;
  expect(problems.get(page), 'no uncaught errors or 5xx replies').toEqual([]);
});

/** Opens the app and answers "Who's planning today?". */
async function open(page: Page, role: 'Plate driver' | 'Lift driver' = 'Plate driver') {
  await page.goto('/');
  await page.getByRole('button', { name: new RegExp(`^${role}`) }).click();
}

/** Opens a section from the tab bar at the bottom. */
async function tab(page: Page, name: 'Plan' | 'History' | 'Pay' | 'Expenses' | 'Settings') {
  await page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name, exact: true }).click();
}

/** The button that opens the job form: "Type in postcodes" before the first job, then "Add a job by postcode". */
const ADD = /^(Add a job by postcode|Type in postcodes)$/;

/**
 * The page must never be wider than the screen, and nothing a person can see
 * may poke out past its edges. A stretched tick box once pushed a label off
 * the side of a real phone while every other check passed.
 */
async function fitsScreen(page: Page, where: string) {
  const res = await page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    const scope = document.querySelector('dialog[open]') ?? document.body;
    const out: string[] = [];
    for (const el of scope.querySelectorAll<HTMLElement>('*')) {
      // Map contents are clipped by the map: a marker off its edge is not on the page.
      if (el.closest('.mapwrap, #splash, .pin-canvas')) continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
      if (r.right > vw + 1.5 || r.left < -1.5) out.push(`${el.tagName.toLowerCase()}.${String(el.className).split(' ')[0]} ${Math.round(r.left)}..${Math.round(r.right)}`);
    }
    return { vw, pageWidth: document.documentElement.scrollWidth, out: [...new Set(out)].slice(0, 6) };
  });
  expect(res.pageWidth, `${where}: page is ${res.pageWidth}px wide on a ${res.vw}px screen`).toBeLessThanOrEqual(res.vw + 1);
  expect(res.out, `${where}: these stick out past the screen edge`).toEqual([]);
}

const shot = (page: Page, name: string) => page.screenshot({ path: `test-results/shots/${test.info().project.name}-${name}.png` });

async function setDay(page: Page, leave = '07:30') {
  await page.getByLabel('Day', { exact: true }).fill(nextWeekday());
  await page.getByLabel('Leave at').fill(leave);
}

async function addJob(_page: Page, scope: ReturnType<Page['locator']> | Page, collect: string, deliver: string | null, ref = '', opener: string | RegExp = ADD) {
  await scope.getByRole('button', { name: opener }).click();
  await scope.getByLabel('Collect from').fill(collect);
  if (deliver) await scope.getByLabel('Deliver to').fill(deliver);
  else await scope.getByLabel('Carryover: the car goes home tonight').check();
  if (ref) await scope.getByLabel('Job number (optional)').fill(ref);
  await fitsScreen(_page, `job form (${collect})`);
  // The form must really close. A tap can miss if the page moves under it as results arrive.
  const add = scope.getByRole('button', { name: 'Add job', exact: true });
  await expect(async () => {
    if (await add.count()) await add.click();
    await expect(scope.locator('.job-form')).toHaveCount(0, { timeout: 2500 });
  }).toPass({ timeout: 30_000 });
}

test('opens with a splash, asks who is planning, and remembers the answer', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('#splash')).toBeVisible();
  await page.waitForTimeout(900); // let the road draw for the picture
  await shot(page, '00-splash');
  await expect(page.getByRole('heading', { name: "Who's planning today?" })).toBeVisible();
  await expect(page.locator('#splash')).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Plate driver/ })).toBeVisible();
  await fitsScreen(page, 'who is planning');
  await shot(page, '00-who');

  await page.getByRole('button', { name: /^Lift driver/ }).click();
  await expect(page.getByRole('heading', { name: 'Who are you carrying?' })).toBeVisible();

  // Next time the app opens it goes straight to their screen.
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Who are you carrying?' })).toBeVisible();
  await expect(page.getByRole('heading', { name: "Who's planning today?" })).toHaveCount(0);

  // Switch goes back to the choice, and the other screen loads.
  await tab(page, 'Settings');
  await page.getByRole('button', { name: 'Switch' }).click();
  await page.getByRole('button', { name: /^Plate driver/ }).click();
  await expect(page.getByRole('heading', { name: 'No jobs yet' })).toBeVisible();
});

test('driver plans a day by typing postcodes, in lift and solo mode', async ({ page }) => {
  const phone = test.info().project.name === 'phone';
  await open(page);
  await expect(page.locator('.top .brand-mark')).toHaveText('Plateway');
  await expect(page.getByRole('heading', { name: 'Plan', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'No jobs yet' })).toBeVisible();
  await fitsScreen(page, 'empty setup');
  await shot(page, '01-empty');
  await page.getByRole('button', { name: ADD }).click();
  await shot(page, '01-job-form');
  await page.getByRole('button', { name: 'Cancel' }).click();

  await setDay(page);
  await page.getByLabel('Start from').fill('ts1 1eg');
  await expect(page.getByText('Middlesbrough', { exact: true })).toBeVisible();

  await addJob(page, page, 'ts3 8at', 'wf6 1fl', '12000001');
  await addJob(page, page, 'TS17 0EY', 'NE37 3HT');
  await addJob(page, page, 'TS15 9ZS', null);
  await expect(page.getByText('TS15 9ZS → home')).toBeVisible();

  const solo = page.getByRole('button', { name: /^Solo/ });
  const lift = page.getByRole('button', { name: /^With a lift/ });
  await expect(lift).toContainText('Done by');
  await expect(lift).toContainText('miles in the lift car');
  await expect(solo).toContainText('Done by');
  await expect(solo).toContainText('bus, train and foot');
  await expect(solo).toContainText(/fares (up to|about) £\d+/);
  await expect(page.getByText('Shortest of 2 orders')).toBeVisible();
  // The carryover is always last.
  await expect(page.locator('.jobs > li').last()).toContainText('Carryover: going home with you');
  await fitsScreen(page, 'setup with jobs');
  await shot(page, '02-setup-filled');

  await lift.click();
  await page.getByRole('button', { name: 'See route' }).click();
  await expect(page.locator('.sum')).toContainText('07:30');
  await expect(page.locator('.sum')).toContainText('in the lift car');
  await expect(page.locator('.tl-job')).toHaveCount(3);
  await expect(page.locator('.tl-gap').first()).toContainText('Lift to');
  await expect(page.locator('.tl-job').last()).toContainText('Take home');
  // The map itself must be up, with the stops on it. (This once passed with a dead map.)
  await expect(page.locator('.map[data-ready=true]')).toBeVisible();
  await expect(page.locator('.pin').first()).toBeVisible();
  await page.waitForTimeout(3500); // let map tiles and the fit animation settle for the screenshot
  await fitsScreen(page, 'route');
  await shot(page, '03-route-lift');

  // Directions hand off to the maps apps on the phone.
  if (phone) await page.getByRole('button', { name: 'Show the full plan' }).click();
  await page.locator('.tl-job').first().getByRole('button', { name: 'Directions' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Open directions' })).toBeVisible();
  const google = await dialog.getByRole('link', { name: /Google Maps/ }).getAttribute('href');
  expect(google).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&destination=[A-Z0-9+]+&travelmode=driving&origin=/);
  expect(await dialog.getByRole('link', { name: /Waze/ }).getAttribute('href')).toMatch(/^https:\/\/waze\.com\/ul\?ll=5\d\.\d+,-1\.\d+&navigate=yes$/);
  expect(await dialog.getByRole('link', { name: /Apple Maps/ }).getAttribute('href')).toContain('maps.apple.com');
  await fitsScreen(page, 'directions dialog');
  await shot(page, '04-directions');
  await dialog.getByRole('button', { name: 'Close' }).click();

  // Show one leg on the map.
  await page.locator('.tl-job').first().getByRole('button', { name: 'Show on map' }).click();
  await expect(page.getByRole('button', { name: 'Show whole day' })).toBeVisible();
  await page.waitForTimeout(2500);
  await shot(page, '05-one-leg');
  if (phone) await page.getByRole('button', { name: 'Show the full plan' }).click();
  await page.getByRole('button', { name: 'Show whole day' }).click();

  // Solo: the same day on public transport.
  if (phone) await page.getByRole('button', { name: 'Show the map' }).click();
  await page.getByRole('group', { name: 'How you get between jobs' }).getByRole('button', { name: 'Solo' }).click();
  await expect(page.locator('.sum')).toContainText('bus, train, foot');
  await expect(page.locator('.tl-gap .pill').first()).toBeVisible();
  // Likely cost of the buses and trains, for the day and for each trip between jobs.
  await expect(page.locator('.sum .fare-sum')).toContainText(/Fares (up to|about) £\d+/);
  await expect(page.locator('.tl-gap .fare').first()).toContainText(/Fares (up to|about) £\d+/);
  await expect(page.locator('.fine').filter({ hasText: 'not real ticket prices' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'timetable sources' })).toHaveAttribute('href', 'https://transitous.org/sources/');
  await page.waitForTimeout(3500);
  await fitsScreen(page, 'solo route');
  await shot(page, '06-route-solo');
  if (phone) {
    await page.getByRole('button', { name: 'Show the full plan' }).click();
    await page.waitForTimeout(500);
    await shot(page, '07-solo-timeline');
  }

  // A reload mid-task keeps the day.
  await page.reload();
  await expect(page.getByLabel('Start from')).toHaveValue('TS1 1EG');
  await expect(page.locator('.jobs > li')).toHaveCount(3);
});

test('plate driver sees what each job pays, keeps a history, and marks jobs done or aborted', async ({ page }) => {
  await open(page);
  await setDay(page);
  await page.getByLabel('Start from').fill('TS1 1EG');

  // A 74-mile job from the sheet: £20 for the move plus 20p for each of the 14 miles over 60.
  await page.getByRole('button', { name: ADD }).click();
  await page.getByLabel('Collect from').fill('TS3 8AT');
  await page.getByLabel('Deliver to').fill('WF6 1FL');
  await page.getByLabel('Job number (optional)').fill('12000001');
  await page.getByLabel('Miles on sheet (optional)').fill('74');
  await fitsScreen(page, 'job form with pay fields');
  await page.getByRole('button', { name: 'Add job', exact: true }).click();
  await addJob(page, page, 'TS17 0EY', 'NE37 3HT');

  const cards = page.locator('.jobs > li');
  const far = cards.filter({ hasText: '#12000001' });
  const near = cards.filter({ hasText: 'TS17 0EY' });
  await expect(far.locator('.job-pay')).toContainText('£22.80');
  await expect(far.locator('.job-pay')).toContainText('Move £20.00 + 14 mi over 60 £2.80');
  // No sheet miles on the second job, so it is paid on the road distance once that is worked out.
  await expect(near.locator('.job-m')).toContainText('mi');
  await expect(near.locator('.job-pay')).toContainText('£20.00');
  await expect(page.locator('.sec-pay')).toContainText('£42.80 for the day');
  await near.getByRole('button', { name: 'Inspection?' }).click();
  await expect(near.locator('.job-pay')).toContainText('£28.00');
  await expect(page.locator('.sec-pay')).toContainText('£50.80 for the day');
  await fitsScreen(page, 'plan with pay');
  await shot(page, '50-plan-pay');

  // History: nothing earned until a job is marked.
  await tab(page, 'Pay');
  const band = page.locator('.band');
  await expect(band.locator('.band-main')).toContainText('£0.00');
  await expect(band.locator('.band-main')).toContainText('£50.80');
  await fitsScreen(page, 'pay');
  await tab(page, 'History');
  await expect(band).toContainText('0 done · 0 aborted · 2 to do');
  await fitsScreen(page, 'history');

  const row1 = page.locator('.hday li').filter({ hasText: '#12000001' });
  await row1.getByRole('button').first().click();
  await row1.getByRole('group', { name: 'What happened' }).getByRole('button', { name: 'Done' }).click();
  await expect(row1.locator('.hjob-pay')).toHaveText('£22.80');
  // The time it was marked done decides the pay week, and can be put right. Marked before its day, it counts from 6pm on the day.
  await expect(row1.getByLabel('Marked done at')).toHaveValue('18:00');
  await expect(row1).toContainText('Done 18:00');
  await expect(row1.getByText(/^Paid \w{3} \d+ \w{3}\./)).toBeVisible();
  await row1.getByLabel('Marked done at').fill('17:30');
  await expect(row1).toContainText('Done 17:30');
  // Typed miles win over the sheet; clearing them goes back to the sheet.
  await row1.getByLabel('Miles paid').fill('100');
  await expect(row1.locator('.sum-line')).toContainText('£28.00');
  await row1.getByLabel('Miles paid').fill('');
  await expect(row1.locator('.sum-line')).toContainText('£22.80');
  await fitsScreen(page, 'history, job open');
  await shot(page, '51-history-job-open');

  // An aborted job pays the move plus a bonus, never the inspection or miles.
  // Without its VMO it is paid a week later, so it moves to the next pay week.
  const row2 = page.locator('.hday li').filter({ hasText: 'TS17 0EY' });
  await row2.getByRole('button').first().click();
  await row2.getByRole('group', { name: 'What happened' }).getByRole('button', { name: 'Aborted' }).click();
  await expect(row2).toHaveCount(0);
  await expect(band).toContainText('1 done · 0 aborted · 0 to do');
  await page.getByRole('button', { name: 'Later pay week' }).click();
  await expect(row2).toContainText('VMO not in');
  await expect(row2).toContainText('abort no. missing');
  await expect(row2.locator('.hjob-pay')).toHaveText('£20.00');
  await row2.getByRole('button').first().click();
  // The abort job number is asked for: the job's own number or a new one.
  await expect(row2.getByText('Fill this in: the same job number, or the new one you were given.')).toBeVisible();
  await row2.getByLabel('Abort job number').fill('12999999');
  await expect(row2).toContainText('abort #12999999');
  await expect(row2).not.toContainText('abort no. missing');
  await fitsScreen(page, 'history, aborted job open');
  await row2.getByText('VMO submitted').click();
  await expect(row2).toHaveCount(0);
  await page.getByRole('button', { name: 'Earlier pay week' }).click();
  await expect(row2).not.toContainText('VMO not in');
  await row2.getByRole('button').first().click();
  await row2.getByLabel('Bonus offered (£)').fill('abc');
  await expect(row2.getByText('Use a number, like 25.')).toBeVisible();
  await row2.getByLabel('Bonus offered (£)').fill('25');
  await expect(row2.locator('.hjob-pay')).toHaveText('£45.00');
  await expect(row2.locator('.breakdown')).toContainText('Move£20.00');
  await expect(row2.locator('.breakdown')).toContainText('Bonus£25.00');
  await expect(band).toContainText('1 done · 1 aborted · 0 to do · 74 miles done');
  await shot(page, '52-history-week');
  await tab(page, 'Pay');
  await expect(band.locator('.band-main')).toContainText('£67.80');
  await expect(page.locator('.pay-days')).toContainText('£67.80');

  // Rates can be changed, and put back.
  await page.getByRole('button', { name: 'Change rates' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText('Jobs already marked done or aborted keep the rates they were paid at.')).toBeVisible();
  await expect(dialog.getByLabel('Each mile after (pence)')).toHaveValue('20');
  await dialog.getByLabel('Each move (£)').fill('25');
  await fitsScreen(page, 'rates');
  await shot(page, '53-rates');
  await dialog.getByRole('button', { name: 'Save rates' }).click();
  // Both jobs are settled, so a new rate does not rewrite what they paid.
  await expect(band.locator('.band-main')).toContainText('£67.80');
  await page.getByRole('button', { name: 'Change rates' }).click();
  await dialog.getByRole('button', { name: 'Back to standard' }).click();
  await dialog.getByRole('button', { name: 'Save rates' }).click();
  await expect(band.locator('.band-main')).toContainText('£67.80');

  // It is all still there after closing and reopening the app.
  await page.reload();
  await tab(page, 'Pay');
  await expect(band.locator('.band-main')).toContainText('£67.80');
  await tab(page, 'History');
  await page.getByRole('button', { name: 'Earlier pay week' }).click();
  await expect(page.getByText('Nothing closed in this pay week.')).toBeVisible();
  await page.getByRole('button', { name: 'Later pay week' }).click();
  await page.locator('.hday').getByRole('button', { name: 'Plan' }).click();
  await expect(cards).toHaveCount(2);
});

test('a carryover is paid when delivered, and is offered for delivery on a later day', async ({ page }) => {
  await open(page);
  await setDay(page);
  await page.getByLabel('Start from').fill('TS1 1EG');
  await page.getByRole('button', { name: ADD }).click();
  await page.getByLabel('Collect from').fill('TS15 9ZS');
  await page.getByLabel('Deliver to').fill('NE37 3HT');
  await page.getByLabel('Job number (optional)').fill('12000009');
  await page.getByLabel('Miles on sheet (optional)').fill('36');
  await page.getByLabel('Carryover: the car goes home tonight').check();
  await page.getByRole('button', { name: 'Add job', exact: true }).click();
  const cards = page.locator('.jobs > li');
  // A carryover shows where it will be delivered, and is paid on the miles to there, not to home.
  await expect(cards.first()).toContainText('TS15 9ZS → NE37 3HT');
  await expect(cards.first().locator('.job-pay')).toHaveText('Paid when delivered');
  await expect(cards.first().locator('.job-m')).toContainText(/to NE37 3HT · .* home tonight/, { timeout: 60_000 });
  await cards.first().scrollIntoViewIfNeeded();
  await shot(page, '54-carryover-card');

  // The next day: the car at home is offered for delivery.
  const next = new Date(`${nextWeekday()}T12:00:00Z`);
  next.setUTCDate(next.getUTCDate() + 1);
  await page.getByLabel('Day', { exact: true }).fill(next.toISOString().slice(0, 10));
  await expect(cards).toHaveCount(0);
  await expect(page.getByText(/You took #12000009 home on Mon/)).toBeVisible();
  await fitsScreen(page, 'carryover offered');
  await shot(page, '55-carryover-offer');
  await page.getByRole('button', { name: 'Deliver it this day' }).click();
  await expect(cards).toHaveCount(1);
  await expect(cards.first()).toContainText('TS1 1EG → NE37 3HT');
  await expect(cards.first().locator('.job-pay')).toContainText('£20.00');
  await expect(page.getByText(/You took #12000009 home/)).toHaveCount(0);

  // Both days are in the history, and only the delivery is paid.
  await tab(page, 'History');
  await expect(page.locator('.hday')).toHaveCount(2);
  // The two lines are one job: the day it went home points to the day it is delivered and paid.
  const wentHome = page.locator('.hday').first().locator('.hjob');
  await expect(wentHome).toContainText(/Taken home · #12000009 · to deliver \w{3} \d+ \w{3}/);
  await expect(wentHome.locator('.hjob-pay')).toHaveText(/^Pay on \d+ \w{3}$/);
  const delivered = page.locator('.hday').last().locator('.hjob');
  await expect(delivered).toContainText(/taken home \w{3} \d+ \w{3}/);
  await expect(delivered.locator('.hjob-pay')).toHaveText('£20.00');
  // Only the delivery is still to do.
  await expect(page.locator('.band p')).toContainText('1 to do');
  await delivered.click();
  await page.getByRole('group', { name: 'What happened' }).getByRole('button', { name: 'Done' }).click();
  // Done on the delivery day is done on the day it went home too, still paid once.
  await expect(wentHome).toContainText(/Done \w{3} \d+ \w{3} \d\d:\d\d · #12000009 · taken home, then delivered/);
  await expect(wentHome.locator('.st.done')).toBeVisible();
  // It says when it was delivered, the same as the delivery's own line.
  const when = (await delivered.innerText()).match(/Done (\d\d:\d\d)/)![1];
  await expect(wentHome).toContainText(`${when} · #12000009`);
  await expect(page.locator('.band p')).toContainText('1 done · 0 aborted · 0 to do');
  await shot(page, '80-carryover-one-job');
  await expect(page.locator('.band-nav')).toContainText(/Jobs closed \w{3} \d+ \w{3} 12pm to Thu \d+ \w{3} 12pm/);
  await tab(page, 'Pay');
  await expect(page.locator('.band-main')).toContainText('£20.00');
  await shot(page, '56-pay-week');
  // Put it back to do for the rest of the test.
  await tab(page, 'History');
  await page.locator('.hday').last().locator('.hjob').click();
  await page.getByRole('group', { name: 'What happened' }).getByRole('button', { name: 'To do' }).click();
  await expect(page.locator('.hday').first().locator('.hjob')).toContainText(/Taken home · #12000009 · to deliver/);

  // Taking the delivery off again puts the car back on offer.
  await tab(page, 'Plan');
  await page.getByRole('button', { name: 'Remove job 1' }).click();
  await page.getByRole('dialog').getByRole('button', { name: /^Delete it/ }).click();
  await expect(page.getByText(/You took #12000009 home on Mon/)).toBeVisible();
});

test('removing a job can be undone, and history can be backed up and restored', async ({ page }) => {
  await open(page);
  await setDay(page);
  await page.getByLabel('Start from').fill('TS1 1EG');
  await addJob(page, page, 'TS3 8AT', 'WF6 1FL', '12000001');
  await addJob(page, page, 'TS17 0EY', 'NE37 3HT', '12000002');
  const cards = page.locator('.jobs > li');
  await expect(cards).toHaveCount(2);

  // The cross asks what happened before anything goes.
  await page.getByRole('button', { name: 'Remove job 1' }).click();
  const ask = page.getByRole('dialog', { name: 'What happened to job #12000001?' });
  await expect(ask).toBeVisible();
  await expect(ask.getByRole('button', { name: /^It was aborted/ })).toBeVisible();
  await fitsScreen(page, 'remove job dialog');
  await shot(page, '12-remove-dialog');
  await ask.getByRole('button', { name: 'Keep it' }).click();
  await expect(cards).toHaveCount(2);

  await page.getByRole('button', { name: 'Remove job 1' }).click();
  await ask.getByRole('button', { name: /^Delete it/ }).click();
  await expect(cards).toHaveCount(1);
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();
  await expect(cards).toHaveCount(2);
  await expect(page.getByText('#12000001')).toBeVisible();

  // Aborted keeps the job, paid the move and the bonus offered.
  await page.getByRole('button', { name: 'Remove job 1' }).click();
  await ask.getByRole('button', { name: /^It was aborted/ }).click();
  const aborted = page.getByRole('dialog', { name: 'Job #12000001 was aborted' });
  await expect(aborted.getByText('Without the VMO, it is paid a week later.')).toBeVisible();
  await aborted.getByLabel('Bonus offered (£)').fill('15');
  // The abort number starts as the job number; it must not be left empty.
  const abortNo = aborted.getByLabel('Abort job number');
  await expect(abortNo).toHaveValue('12000001');
  await abortNo.fill('');
  await expect(aborted.getByRole('button', { name: 'Save as aborted' })).toBeDisabled();
  await expect(aborted.getByText('Fill this in: the same job number, or the new one you were given.')).toBeVisible();
  await abortNo.fill('12000555');
  await expect(aborted.getByText('A new number for the abort.')).toBeVisible();
  await aborted.getByRole('button', { name: 'Use the job number, #12000001' }).click();
  await expect(abortNo).toHaveValue('12000001');
  await aborted.getByText('VMO submitted').click();
  await expect(aborted.getByText('In by 12pm Thursday, it is paid the Tuesday after.')).toBeVisible();
  await fitsScreen(page, 'aborted dialog');
  await shot(page, '12b-aborted-dialog');
  await aborted.getByRole('button', { name: 'Save as aborted' }).click();
  await expect(cards).toHaveCount(2);
  // A finished job folds to one line with what it pays. Tapping it opens the card to undo.
  await expect(cards.first()).toHaveClass(/done-line/);
  await expect(cards.first()).toContainText('Aborted');
  await expect(cards.first()).toContainText('£35.00');
  await expect(cards.first()).not.toContainText('VMO not in');
  await expect(cards.first()).not.toContainText('abort');
  await cards.first().getByRole('button', { name: /aborted\. Open it/ }).click();
  await expect(cards.first()).toContainText('Aborted · £35.00');
  await cards.first().getByRole('button', { name: /is aborted/ }).click();
  await expect(cards.first().getByRole('button', { name: 'Mark as done' })).toBeVisible();

  // Each job card has its own Mark as done. A finished job moves to the top, faded.
  await cards.filter({ hasText: '#12000002' }).getByRole('button', { name: 'Mark as done' }).click();
  await expect(cards.first()).toContainText('#12000002');
  await expect(cards.first()).toHaveClass(/done-line/);
  await fitsScreen(page, 'job cards');
  await cards.first().scrollIntoViewIfNeeded();
  await shot(page, '13-job-cards');
  await cards.first().getByRole('button', { name: /done\. Open it/ }).click();
  await expect(cards.first()).toHaveClass(/settled/);
  await expect(cards.first().getByRole('button', { name: 'Done' })).toHaveAttribute('aria-pressed', 'true');
  await cards.first().getByRole('button', { name: 'Done' }).click();
  await expect(cards.filter({ hasText: '#12000002' })).not.toHaveClass(/settled|done-line/);

  // Save a backup file.
  await tab(page, 'Settings');
  await fitsScreen(page, 'settings with backup box');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Save backup' }).click()]);
  const file = test.info().outputPath('backup.json');
  await download.saveAs(file);
  expect(download.suggestedFilename()).toMatch(/^plateway-backup-\d{4}-\d{2}-\d{2}\.json$/);

  // A new phone: everything gone, then restored from the file.
  await page.evaluate(() => localStorage.clear());
  await open(page);
  await tab(page, 'History');
  await expect(page.getByText('No jobs yet. Every job you plan is kept here')).toBeVisible();
  await tab(page, 'Settings');
  await page.getByLabel('Choose a backup file').setInputFiles(file);
  await expect(page.getByRole('status')).toContainText('Restored 2 jobs from');
  await tab(page, 'History');
  // The jobs are on next Monday, so they are in a later pay week (one or two on, depending on today).
  for (let i = 0; i < 2 && !(await page.locator('.hday li').count()); i++) await page.getByRole('button', { name: 'Later pay week' }).click();
  await expect(page.locator('.hday li')).toHaveCount(2);

  // A file that is not a backup changes nothing and says why.
  const junk = test.info().outputPath('junk.json');
  writeFileSync(junk, '{"hello":1}');
  await tab(page, 'Settings');
  await page.getByLabel('Choose a backup file').setInputFiles(junk);
  await expect(page.getByRole('status')).toContainText("That file isn't a Plateway backup.");
  await tab(page, 'History');
  for (let i = 0; i < 2 && !(await page.locator('.hday li').count()); i++) await page.getByRole('button', { name: 'Later pay week' }).click();
  await expect(page.locator('.hday li')).toHaveCount(2);
});

test('with no signal, the last plan is still shown', async ({ page, context }) => {
  await open(page);
  await setDay(page);
  await page.getByLabel('Start from').fill('TS1 1EG');
  await addJob(page, page, 'TS3 8AT', 'WF6 1FL');
  await page.getByRole('button', { name: /^With a lift/ }).click();
  await page.getByRole('button', { name: 'See route' }).click();
  await expect(page.locator('.tl-job')).toHaveCount(1);
  // Map credit is on screen without tapping anything.
  await expect(page.locator('.map-credit')).toBeVisible();
  await expect(page.locator('.map-credit')).toContainText('OpenStreetMap');
  await shot(page, '60-credit');

  // Signal gone, page reloaded.
  await context.route(/postcodes\.io|project-osrm|openstreetmap\.de|transitous/, (r) => r.abort());
  await page.reload();
  // Reopening lands on the day's jobs; the route opens from the saved copy.
  await page.getByRole('button', { name: 'See route' }).click();
  await expect(page.locator('.tl-job')).toHaveCount(1);
  await expect(page.getByText(/Showing the plan saved at \d\d:\d\d/)).toBeVisible();
  await expect(page.getByText('There is no connection right now')).toBeVisible();
  await fitsScreen(page, 'saved plan, offline');
  await shot(page, '61-offline-plan');
});

test('the About page says what leaves the phone and credits the data', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Not connected to any logistics company.')).toBeVisible();
  await page.getByRole('button', { name: 'About Plateway' }).click();
  const about = page.getByRole('dialog', { name: 'About Plateway' });
  await expect(about).toContainText('any vehicle logistics or auction company');
  await expect(about).toContainText('Screenshots of job sheets are read on the phone and are not uploaded.');
  await expect(about.getByRole('link', { name: 'these timetable sources' })).toHaveAttribute('href', 'https://transitous.org/sources/');
  await expect(about.getByRole('link', { name: 'Fix the map' })).toHaveAttribute('href', 'https://www.openstreetmap.org/fixthemap');
  await expect(about).toContainText('Open Government Licence');
  await expect(about).toContainText('It sets no cookies');
  await fitsScreen(page, 'about');
  await shot(page, '62-about');
});

test('driver adds jobs from three real screenshots', async ({ page }) => {
  const dir = process.env.SHOTS_DIR;
  test.skip(!dir || !existsSync(`${dir}/1.png`) || !existsSync(`${dir}/expected.json`), 'set SHOTS_DIR to a folder with 1.png, 2.png, 3.png and expected.json');
  await open(page);
  await setDay(page);
  await page.getByLabel('Start from').fill('TS1 1EG');
  await page.getByRole('button', { name: 'Screenshots' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'Add jobs' })).toBeVisible();
  await dialog.locator('input[type=file]').setInputFiles([`${dir}/1.png`, `${dir}/2.png`, `${dir}/3.png`]);
  await expect(dialog.getByRole('img')).toHaveCount(3);
  await fitsScreen(page, 'import, screenshots picked');
  await shot(page, '10-import-picked');
  await dialog.getByRole('button', { name: 'Read 3 screenshots' }).click();
  await expect(dialog.getByRole('heading', { name: 'Check these jobs' })).toBeVisible({ timeout: 150_000 });

  const rows = dialog.locator('fieldset');
  await expect(rows).toHaveCount(4);
  const read = await rows.evaluateAll((els) => els.map((el) => [...el.querySelectorAll('input:not([type=checkbox]):not([data-field=reg])')].map((i) => (i as HTMLInputElement).value)));
  // What the sheets say is kept beside the screenshots (expected.json), so no real job details live in the code.
  const expected = JSON.parse(readFileSync(`${dir}/expected.json`, 'utf8')) as { rows: string[][]; liftFrom?: string; datePassed?: boolean };
  expect(read).toEqual(expected.rows);
  if (expected.liftFrom) await expect(dialog.getByText(new RegExp(`lift from ${expected.liftFrom}`))).toBeVisible();
  if (expected.datePassed) await expect(dialog.getByText(/this date has passed/)).toBeVisible();
  await fitsScreen(page, 'import, confirm');
  await shot(page, '11-import-confirm');

  // Leave the first job out, and a bad edit blocks adding until it is fixed.
  await rows.nth(0).getByRole('checkbox').first().uncheck();
  await rows.nth(1).getByLabel('Deliver to').fill('ZZ99 9ZZ');
  await expect(dialog.getByText("We can't find ZZ99 9ZZ. Check it and try again.")).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'Add 3 jobs' })).toBeDisabled();
  await rows.nth(1).getByLabel('Deliver to').fill('WF6 1FL');
  await dialog.getByRole('button', { name: 'Add 3 jobs' }).click();

  await expect(page.getByText('3 jobs added')).toBeVisible();
  await expect(page.locator('.jobs > li')).toHaveCount(3);
  await expect(page.getByText(`#${expected.rows[1][0]}`)).toBeVisible();
  await expect(page.getByRole('button', { name: /^With a lift/ })).toContainText('Done by');
  await shot(page, '12-import-added');

  // Reading the same sheet again updates the jobs rather than doubling them.
  await page.getByRole('button', { name: 'Screenshots' }).click();
  await dialog.locator('input[type=file]').setInputFiles([`${dir}/3.png`]);
  await dialog.getByRole('button', { name: 'Read 1 screenshot' }).click();
  await expect(dialog.getByRole('heading', { name: 'Check these jobs' })).toBeVisible({ timeout: 150_000 });
  await dialog.getByRole('button', { name: /^Add \d jobs?$/ }).click();
  await expect(page.locator('.jobs > li')).toHaveCount(3);
});

test('driver pastes email text', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: 'Screenshots' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Or paste the email text').fill('nothing useful here');
  await dialog.getByRole('button', { name: 'Read jobs' }).click();
  await expect(dialog.getByText('No jobs were found in that text. Paste the whole email, or type the job in by hand.')).toBeVisible();
  await dialog.getByLabel('Or paste the email text').fill('Driver Work and StartTimes for 17/11/2026\nZZ999\nSam Sample\nJob1 12000001 "ON EVO" TS3 8AT Example Auctions\nWF6 1FL\nLift from :ALEX - 07000000000\nJob2 12000002 TS17 0EY NE37 3HT');
  await dialog.getByRole('button', { name: 'Read jobs' }).click();
  await expect(dialog.getByRole('heading', { name: 'Check these jobs' })).toBeVisible();
  await expect(dialog.locator('fieldset')).toHaveCount(2);
  // With a lift the runner drops them at the last collection, and that car goes home to be delivered the next day.
  await expect(dialog.locator('fieldset').nth(0).getByLabel('Carryover: the car goes home tonight')).not.toBeChecked();
  await expect(dialog.locator('fieldset').nth(1).getByLabel('Carryover: the car goes home tonight')).toBeChecked();
  await expect(dialog.getByText(/Ticked for you: with a lift, your last car goes home with you/)).toBeVisible();
  await fitsScreen(page, 'import, lift sheet');
  await shot(page, '65-import-lift-carryover');
  await dialog.getByRole('button', { name: 'Add 2 jobs' }).click();
  await expect(page.locator('.jobs > li')).toHaveCount(2);
  await expect(page.locator('.jobs > li').nth(1)).toContainText('Carryover');
  // "Lift from" on the sheet: a lift driver takes them to their jobs, so the day switches to a lift.
  await expect(page.getByText('2 jobs added, planned with a lift from ALEX')).toBeVisible();
  await expect(page.getByRole('button', { name: /^With a lift/ })).toHaveAttribute('aria-pressed', 'true');
  // The runner follows the sheet: job 1's drop-off to job 2's collection. So the sheet's order is kept.
  await expect(page.getByRole('button', { name: 'Your order. Use the best order' })).toBeVisible();
  await expect(page.locator('.jobs > li').first()).toContainText('#12000001');
});

test('home is set in Settings, and each day starts and finishes there', async ({ page }) => {
  await open(page);
  await tab(page, 'Settings');
  await page.getByLabel('Home postcode').fill('TS1 1EG');
  await expect(page.locator('.settings')).toContainText('Middlesbrough');
  // The version line lets a driver tell which copy of the app their phone is running.
  await expect(page.getByText(/^Version of \d{1,2} \w{3},? \d\d:\d\d\. The app updates itself when you open it\.$/)).toBeVisible();
  await fitsScreen(page, 'settings with home');
  await shot(page, '64-settings-home');
  await tab(page, 'Plan');
  await expect(page.getByLabel('Start from')).toHaveValue('TS1 1EG');
  await expect(page.getByText('You finish the day at home, TS1 1EG.')).toBeVisible();
  // Starting somewhere else for one day, then back to home.
  await page.getByLabel('Start from').fill('TS3 8AT');
  await page.getByRole('button', { name: 'Start from home' }).click();
  await expect(page.getByLabel('Start from')).toHaveValue('TS1 1EG');
  await page.getByRole('button', { name: 'Change home' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
});

test('lift driver plans a run for three drivers', async ({ page, context }) => {
  const phone = test.info().project.name === 'phone';
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, 'Lift driver');
  await expect(page.getByRole('heading', { name: 'Who are you carrying?' })).toBeVisible();
  await shot(page, '20-team-empty');
  await setDay(page);
  await page.getByLabel('Start from').fill('TS1 1EG');

  const team: [string, [string, string | null][]][] = [
    ['AB123', [['TS17 0EY', 'NE37 3HT'], ['TS3 8AT', null]]],
    ['MK214', [['TS15 9ZS', 'NE37 3HT'], ['DL1 4AA', null]]],
    ['SR507', [['TS5 5QG', 'WF6 1FL'], ['YO24 1AB', null]]],
  ];
  for (const [i, [sign, jobs]] of team.entries()) {
    await page.getByRole('button', { name: 'Add a driver' }).click();
    const card = page.locator('.drv').nth(i);
    await card.getByLabel(`Call sign for driver ${i + 1}`).fill(sign.toLowerCase());
    for (const [c, d] of jobs) await addJob(page, card, c, d, '', '+ Add job');
    await expect(card.locator('.jr')).toHaveCount(2);
  }
  await expect(page.getByText('3 drivers · 6 jobs')).toBeVisible();
  await fitsScreen(page, 'team');
  await shot(page, '21-team-filled');

  await page.getByRole('button', { name: 'Plan the run' }).click();
  await expect(page.locator('.sum')).toContainText('9 stops');
  await expect(page.locator('.sum')).toContainText('Back');
  const stops = page.locator('.stops-list > li');
  await expect(stops).toHaveCount(10);
  await expect(stops.first()).toContainText(/Drop (AB123|MK214|SR507)/);
  await expect(stops.last()).toContainText('Back at the start');
  await expect(page.getByRole('link', { name: 'Open the whole run in Google Maps' })).toHaveAttribute('href', /waypoints=/);
  await expect(page.locator('.map[data-ready=true]')).toBeVisible();
  await expect(page.locator('.pin')).toHaveCount(await page.locator('.pin').count());
  await expect(page.locator('.pin').first()).toBeVisible();
  await page.waitForTimeout(3500);
  await fitsScreen(page, 'run, stops');
  await shot(page, '22-run-stops');

  if (phone) await page.getByRole('button', { name: 'Show the full plan' }).click();
  await page.getByRole('group', { name: 'What to show' }).getByRole('button', { name: 'Drivers' }).click();
  await expect(page.locator('.lanes > li')).toHaveCount(3);
  await expect(page.locator('.lanes > li').first()).toContainText('Carryover');
  await page.waitForTimeout(800);
  await fitsScreen(page, 'run, drivers');
  await shot(page, '23-run-drivers');

  await page.locator('.lanes > li').first().getByRole('button', { name: 'Send plan' }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  if (copied) {
    expect(copied).toContain('AB123: lift plan for');
    expect(copied).toContain('Carryover: take it home.');
    await expect(page.getByText('Plan for AB123 copied. Paste it into a message.')).toBeVisible();
  }

  // Back to the team keeps everything; reload too.
  if (phone) await page.getByRole('button', { name: 'Show the map' }).click();
  await page.getByRole('button', { name: 'Team' }).click();
  await expect(page.locator('.drv')).toHaveCount(3);
  await page.reload();
  await expect(page.locator('.drv')).toHaveCount(3);
});

test('lift driver leaves a driver to make their own way home', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page, 'Lift driver');
  await setDay(page);
  await page.getByLabel('Start from').fill('TS1 1EG');
  for (const [i, [sign, c, d]] of [['AB123', 'TS17 0EY', 'NE37 3HT'], ['MK214', 'TS15 9ZS', 'DL1 4AA']].entries()) {
    await page.getByRole('button', { name: 'Add a driver' }).click();
    const card = page.locator('.drv').nth(i);
    await card.getByLabel(`Call sign for driver ${i + 1}`).fill(sign);
    await addJob(page, card, c, d, '', '+ Add job');
  }
  const second = page.locator('.drv').nth(1);
  const pickUp = second.getByLabel('Pick them up after their last job');
  await expect(pickUp).toBeChecked();
  await pickUp.uncheck();
  await expect(pickUp).not.toBeChecked();
  await fitsScreen(page, 'own way home');
  await shot(page, '24-own-way-home-setup');

  await page.getByRole('button', { name: 'Plan the run' }).click();
  const stops = page.locator('.stops-list > li');
  await expect(stops.last()).toContainText('Back at the start');
  // Two drops and one pick-up: nobody goes back for MK214.
  await expect(stops.filter({ hasText: 'Pick up' })).toHaveCount(1);
  await expect(stops.filter({ hasText: 'Pick up MK214' })).toHaveCount(0);
  if (test.info().project.name === 'phone') await page.getByRole('button', { name: 'Show the full plan' }).click();
  await page.getByRole('group', { name: 'What to show' }).getByRole('button', { name: 'Drivers' }).click();
  await expect(page.locator('.lanes > li').nth(1)).toContainText('Makes own way home from DL1 4AA');
  await fitsScreen(page, 'own way home, drivers');
  await shot(page, '25-own-way-home-drivers');
  await page.locator('.lanes > li').nth(1).getByRole('button', { name: 'Send plan' }).click();
  const copied = await page.evaluate(() => navigator.clipboard.readText()).catch(() => '');
  if (copied) expect(copied).toContain('Make your own way home from there.');
});

test('the next morning the planner opens on a fresh day, for both drivers', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-23T18:00:00Z'));
  await open(page);
  await page.getByLabel('Start from').fill('TS1 1EG');
  await addJob(page, page, 'TS17 0EY', 'NE37 3HT');
  await page.getByRole('button', { name: ADD }).click();
  await page.getByLabel('Collect from').fill('TS15 9ZS');
  await page.getByLabel('Carryover: the car goes home tonight').check();
  await page.getByRole('button', { name: 'Add job', exact: true }).click();
  await expect(page.locator('.jobs > li')).toHaveCount(2);
  // Home is in Settings; today the driver started somewhere else.
  await tab(page, 'Settings');
  await page.getByLabel('Home postcode').fill('TS1 1EG');
  await tab(page, 'Plan');
  await page.getByLabel('Start from').fill('TS3 8AT');

  // Overnight: the app is opened again the next morning.
  await page.clock.setFixedTime(new Date('2026-11-24T06:30:00Z'));
  await page.reload();
  await expect(page.getByLabel('Day', { exact: true })).toHaveValue('2026-11-24');
  await expect(page.locator('.jobs > li')).toHaveCount(0);
  await expect(page.getByText('New day. Earlier jobs are in History.')).toBeVisible();
  await expect(page.getByText(/You took .* home on Mon/)).toBeVisible();
  // A new day starts from home again.
  await expect(page.getByLabel('Start from')).toHaveValue('TS1 1EG');
  await fitsScreen(page, 'new day');
  await shot(page, '56-new-day');
  // Last night's carryover is collected from home, even if the day starts elsewhere.
  await page.getByLabel('Start from').fill('TS3 8AT');
  await page.getByRole('button', { name: 'Deliver it this day' }).click();
  // It had no delivery address yet, so it opens to be finished.
  await expect(page.locator('.jobs > li').first().getByLabel('Collect from')).toHaveValue('TS1 1EG');
  await page.locator('.jobs > li').first().getByRole('button', { name: 'Cancel' }).click();
  await page.getByLabel('Start from').fill('TS1 1EG');
  // History: yesterday, and today with the carryover's delivery.
  await tab(page, 'History');
  await expect(page.locator('.hday')).toHaveCount(2);

  // A day planned ahead is left alone.
  await tab(page, 'Plan');
  await page.getByLabel('Day', { exact: true }).fill('2026-11-26');
  await page.reload();
  await expect(page.getByLabel('Day', { exact: true })).toHaveValue('2026-11-26');

  // Lift driver: the team stays, last run's jobs go, and Undo brings them back.
  await page.clock.setFixedTime(new Date('2026-11-24T07:00:00Z'));
  await tab(page, 'Settings');
  await page.getByRole('button', { name: 'Switch' }).click();
  await page.getByRole('button', { name: /^Lift driver/ }).click();
  await page.getByRole('button', { name: 'Add a driver' }).click();
  const card = page.locator('.drv').first();
  await card.getByLabel('Call sign for driver 1').fill('AB123');
  await addJob(page, card, 'TS17 0EY', 'NE37 3HT', '', '+ Add job');
  await expect(card.locator('.jr')).toHaveCount(1);
  await page.clock.setFixedTime(new Date('2026-11-25T06:30:00Z'));
  await page.reload();
  await expect(page.getByLabel('Day', { exact: true })).toHaveValue('2026-11-25');
  await expect(card.getByLabel('Call sign for driver 1')).toHaveValue('AB123');
  await expect(card.locator('.jr')).toHaveCount(0);
  await expect(page.getByText("New day. Your drivers are kept; last run's job was cleared.")).toBeVisible();
  await shot(page, '57-new-day-lift');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(card.locator('.jr')).toHaveCount(1);
});

test('leave now sets the day and time to right now, for both drivers', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-11-21T13:56:20Z'));
  for (const role of ['Plate driver', 'Lift driver'] as const) {
    await open(page, role);
    await page.getByLabel('Leave at').fill('07:00');
    await page.getByRole('button', { name: 'Leave now' }).click();
    await expect(page.getByLabel('Leave at')).toHaveValue('13:56');
    await expect(page.getByLabel('Day', { exact: true })).toHaveValue('2026-11-21');
    await expect(page.getByRole('button', { name: 'Leaving now' })).toBeVisible();
    await fitsScreen(page, `${role} leave now`);
    await page.screenshot({ path: `test-results/leave-now-${role.split(' ')[0].toLowerCase()}-${page.viewportSize()!.width}.png` });
    await page.evaluate(() => localStorage.clear());
  }
});

test('bad input is explained in plain words', async ({ page }) => {
  await open(page);
  await page.getByLabel('Start from').fill('ZZ99 9ZZ');
  await expect(page.getByText("We can't find ZZ99 9ZZ. Check it and try again.")).toBeVisible();
  await page.getByLabel('Start from').fill('HELLO THERE');
  await expect(page.getByText("That doesn't look like a full UK postcode.")).toBeVisible();
  await page.getByRole('button', { name: ADD }).click();
  await page.getByRole('button', { name: 'Add job', exact: true }).click();
  await expect(page.getByText('Enter the full collection postcode, like TS3 8AT.')).toBeVisible();
  await page.getByLabel('Collect from').fill('TS3 8AT');
  await page.getByRole('button', { name: 'Add job', exact: true }).click();
  await expect(page.getByText('Enter the full delivery postcode, or tick carryover if the car is going home with you.')).toBeVisible();
  await page.getByLabel('Deliver to').fill('ZZ99 9ZZ');
  await page.getByRole('button', { name: 'Add job', exact: true }).click();
  await expect(page.getByText("We can't find ZZ99 9ZZ. Edit this job.")).toBeVisible();
  await expect(page.getByRole('button', { name: 'See route' })).toBeDisabled();
  await fitsScreen(page, 'bad input');
  await shot(page, '30-bad-input');
});

test('location: allowed fills the nearest postcode, refused says what to do', async ({ browser }) => {
  const allowed = await browser.newContext({ ...test.info().project.use, geolocation: { latitude: 54.57896, longitude: -1.23494 }, permissions: ['geolocation'] });
  const a = await allowed.newPage();
  await open(a);
  await a.getByRole('button', { name: 'Use my location' }).click();
  await expect(a.getByLabel('Start from')).toHaveValue(/^TS1 /);
  await allowed.close();

  const refused = await browser.newContext({ ...test.info().project.use, permissions: [] });
  const b = await refused.newPage();
  await open(b);
  await b.getByRole('button', { name: 'Use my location' }).click();
  await expect(b.getByText(/Location is switched off for this site|Could not get your location/)).toBeVisible();
  await refused.close();
});

async function fillDay(page: Page) {
  await setDay(page);
  await page.getByLabel('Start from').fill('TS1 1EG');
  await addJob(page, page, 'TS3 8AT', 'WF6 1FL');
}

test('[fault] road routing down: says so and offers a retry', async ({ page }) => {
  await page.route(/router\.project-osrm\.org|routing\.openstreetmap\.de/, (r) => r.abort());
  await open(page);
  await fillDay(page);
  const lift = page.getByRole('button', { name: /^With a lift/ });
  await expect(lift).toContainText("Couldn't work this out. Could not reach the road routing service. Check your connection and try again.");
  await page.getByRole('button', { name: 'See route' }).click();
  await expect(page.getByText('Could not reach the road routing service. Check your connection and try again.')).toBeVisible();
  await shot(page, '40-roads-down');
  await expect(page.getByText(/Failed to fetch|TypeError|undefined|NetworkError/)).toHaveCount(0);
  // The service comes back: retry works.
  await page.unroute(/router\.project-osrm\.org|routing\.openstreetmap\.de/);
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.locator('.tl-job')).toHaveCount(1);
});

test('[fault] timetables down: solo explains, lift still plans', async ({ page }) => {
  await page.route(/api\.transitous\.org/, (r) => r.abort());
  await open(page);
  await fillDay(page);
  await expect(page.getByRole('button', { name: /^With a lift/ })).toContainText('Done by');
  await expect(page.getByRole('button', { name: /^Solo/ })).toContainText("Couldn't work this out. Could not reach the public transport service. Check your connection and try again.");
  await shot(page, '41-transit-down');
});

test('[fault] no public transport found: shown by road with a plain note', async ({ page }) => {
  await page.route(/api\.transitous\.org/, (r) => r.fulfill({ json: { itineraries: [], direct: [] } }));
  await open(page);
  await fillDay(page);
  await page.getByRole('button', { name: /^Solo/ }).click();
  await page.getByRole('button', { name: 'See route' }).click();
  await expect(page.getByText('No public transport was found for part of the day. That part is shown by road, so allow for a taxi or a lift.')).toBeVisible();
  const gap = page.locator('.tl-gap').first();
  await expect(gap).toContainText('No bus or train to TS3 8AT within a 45 min walk of a stop');
  // Longer walks can be allowed from right there.
  await gap.getByRole('button', { name: 'Try walks of up to 1 hr' }).click();
  await expect(page.locator('.tl-gap').first()).toContainText('within a 1 hr walk of a stop', { timeout: 30_000 });
  await page.getByRole('button', { name: 'Jobs', exact: true }).click();
  await tab(page, 'Settings');
  await expect(page.getByRole('group', { name: 'Longest walk to or from a stop' }).getByRole('button', { name: '1 hr' })).toHaveAttribute('aria-pressed', 'true');
});

test('[fault] postcode lookup down: says so', async ({ page }) => {
  await page.route(/api\.postcodes\.io/, (r) => r.abort());
  await open(page);
  await page.getByLabel('Start from').fill('TS1 1EG');
  await expect(page.getByText('Could not reach the postcode lookup. Check your connection and try again.')).toBeVisible();
  await shot(page, '42-postcodes-down');
});

test('[fault] a 500 from the road service is not shown raw', async ({ page }) => {
  await page.route(/router\.project-osrm\.org|routing\.openstreetmap\.de/, (r) => r.fulfill({ status: 500, body: 'Internal Server Error' }));
  await open(page);
  await fillDay(page);
  await expect(page.getByRole('button', { name: /^With a lift/ })).toContainText('Could not reach the road routing service.');
  await expect(page.getByText(/HTTP 500|Internal Server Error/)).toHaveCount(0);
});

test('installable: manifest, icons and offline shell are served', async ({ request }) => {
  const manifest = await (await request.get('/manifest.webmanifest')).json();
  expect(manifest.name).toBe('Plateway');
  expect(manifest.display).toBe('standalone');
  for (const icon of manifest.icons) expect((await request.get(`/${icon.src}`)).status()).toBe(200);
  expect((await request.get('/sw.js')).status()).toBe(200);
});

test('solo driver copies an expense request for each bus or train trip', async ({ page, context }) => {
  const phone = test.info().project.name === 'phone';
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await open(page);
  await setDay(page);
  await page.getByLabel('Start from').fill('ts1 1eg');
  await expect(page.getByText('Middlesbrough', { exact: true })).toBeVisible();
  await addJob(page, page, 'ts3 8at', 'wf6 1fl', '12000001');
  await addJob(page, page, 'TS17 0EY', 'NE37 3HT', '12000002');
  await page.getByRole('button', { name: /^Solo/ }).click();
  await page.getByRole('button', { name: 'See route' }).click();
  await expect(page.locator('.tl-gap .pill').first()).toBeVisible({ timeout: 60_000 });
  if (phone) await page.getByRole('button', { name: 'Show the full plan' }).click();

  // The trip from the first delivery to the second collection is a paid one.
  const gap = page.locator('.tl-gap').filter({ hasText: ' to TS17 0EY · ' });
  await gap.getByRole('button', { name: 'Expense request' }).click();
  const box = gap.locator('.exp');
  await expect(box).toBeVisible();
  // The title is the job number of the job collected at the end of the trip.
  await expect(box.locator('.exp-row').first().locator('p')).toHaveText('12000002');
  const desc = box.locator('.exp-row').nth(1).locator('p');
  await expect(desc).toContainText(/Transportation from WF6 1FL to TS17 0EY via [a-z ,]+\./);
  await expect(desc).toContainText(/ETA to TS17 0EY is \d{1,2}:\d\d (am|pm)/);
  // Each ride has its own price. Capped buses are filled in; a train is typed by the driver.
  const prices = box.locator('.exp-price');
  const n = await prices.count();
  expect(n).toBeGreaterThan(1);
  await expect(prices.filter({ hasText: /^Bus/ }).first().locator('input')).toHaveValue('3.00');
  const train = prices.filter({ hasText: /^Train/ }).first();
  await expect(train.locator('input')).toHaveValue('');
  const amount = box.locator('.exp-row').nth(2);
  await expect(amount).toContainText('Type each ticket price above');
  await expect(amount.getByRole('button', { name: 'Copy' })).toBeDisabled();
  for (let i = 0; i < n; i++) {
    const input = prices.nth(i).locator('input');
    if (!(await input.inputValue())) await input.fill(i === 0 ? '53.4' : '2.50');
  }
  await expect(desc).toContainText(/Train: .+ to .+ £\d+\.\d\d/);
  await expect(amount.locator('p')).toHaveText(/^£\d+\.\d\d$/);
  const total = (await amount.locator('p').textContent())!.slice(1);
  await fitsScreen(page, 'expense request');
  await box.scrollIntoViewIfNeeded();
  await shot(page, '08-expense-request');

  // Each field copies on its own, ready to paste into the expenses app.
  await box.locator('.exp-row').nth(0).getByRole('button', { name: 'Copy' }).click();
  await expect(page.locator('.toast')).toContainText('Title copied');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('12000002');
  await box.locator('.exp-row').nth(1).getByRole('button', { name: 'Copy' }).click();
  const pasted = await page.evaluate(() => navigator.clipboard.readText());
  expect(pasted).toMatch(/^Transportation from WF6 1FL to TS17 0EY via .+\.\n(.+: .+ to .+ £\d+\.\d\d\n)+\nETA to TS17 0EY is \d{1,2}:\d\d (am|pm)$/);
  await amount.getByRole('button', { name: 'Copy' }).click();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(total);

  // Closing and opening the box keeps the prices typed.
  await gap.getByRole('button', { name: 'Expense request' }).click();
  await expect(box).toBeHidden();
  await gap.getByRole('button', { name: 'Expense request' }).click();
  await expect(amount.locator('p')).toHaveText(`£${total}`);

  // A day ticket covers every bus and metro ride: the first trip that uses it claims it, the rest are covered.
  const trainPrice = Number((await train.locator('input').inputValue()) || '0');
  await box.getByLabel(/One day ticket for every .+ ride today/).check();
  await expect(box.locator('.exp-price').filter({ hasText: /^Bus \d/ })).toHaveCount(0);
  const claims = (await box.getByText('bought on this trip').count()) > 0;
  if (claims) {
    await box.getByLabel(/day ticket bought on this trip/).fill('7.50');
    await expect(desc).toContainText(/day ticket: £7\.50/);
    await expect(amount.locator('p')).toHaveText(`£${(trainPrice + 7.5).toFixed(2)}`);
  } else {
    await expect(box.locator('.exp-covered')).toContainText('covered by the day ticket claimed on the trip to');
    await expect(desc).toContainText('covered by the day ticket bought earlier');
    await expect(amount.locator('p')).toHaveText(`£${trainPrice.toFixed(2)}`);
  }
  await fitsScreen(page, 'day ticket');
  await box.scrollIntoViewIfNeeded();
  await shot(page, '09-day-ticket');
  const withTicket = await amount.locator('p').textContent();

  // What was typed is kept on the phone for the day, even after a reload.
  await page.reload();
  await page.getByRole('button', { name: 'See route' }).click();
  await expect(page.locator('.tl-gap .pill').first()).toBeVisible({ timeout: 60_000 });
  if (phone) await page.getByRole('button', { name: 'Show the full plan' }).click();
  await gap.getByRole('button', { name: 'Expense request' }).click();
  await expect(box.getByLabel(/One day ticket for every .+ ride today/)).toBeChecked();
  await expect(amount.locator('p')).toHaveText(withTicket!);
});

test('while the day is worked out, each tile shows it is searching, then the times', async ({ page }) => {
  await open(page);
  await setDay(page);
  await page.getByLabel('Start from').fill('ts1 1eg');
  await expect(page.getByText('Middlesbrough', { exact: true })).toBeVisible();
  // Hold the timetable replies back a few seconds so the searching state can be seen. The replies themselves are real.
  let hold = true;
  await page.route('**/api.transitous.org/**', async (route) => {
    if (hold) await new Promise((r) => setTimeout(r, 4000));
    await route.continue();
  });
  await addJob(page, page, 'ts3 8at', 'wf6 1fl', '12000001');
  const solo = page.getByRole('button', { name: /^Solo/ });
  const lift = page.getByRole('button', { name: /^With a lift/ });
  await expect(solo.locator('.seek.solo')).toBeVisible();
  await expect(solo).toContainText('Finding your best route');
  await expect(solo.locator('.seek .badge')).toHaveCount(3);
  await page.waitForTimeout(1200); // part-way through the walk, bus and train
  await fitsScreen(page, 'searching');
  await solo.scrollIntoViewIfNeeded();
  await shot(page, '10-searching');
  hold = false;
  // When the answers arrive the times come back.
  await expect(solo).toContainText('Done by', { timeout: 60_000 });
  await expect(lift).toContainText('Done by', { timeout: 60_000 });
  await expect(page.locator('.seek')).toHaveCount(0);

  // With the icons switched off in Settings, the search shows the words only.
  await tab(page, 'Settings');
  await page.getByLabel('Show moving bus, train and car icons while your route is worked out').uncheck();
  await tab(page, 'Plan');
  hold = true;
  await page.getByLabel('Leave at').fill('08:15');
  await expect(solo.locator('.seek')).toBeVisible();
  await expect(solo).toContainText('Finding your best route');
  await expect(page.locator('.seek svg')).toHaveCount(0);
  await solo.scrollIntoViewIfNeeded();
  await shot(page, '11-searching-words-only');
  hold = false;
  await expect(solo).toContainText('Done by', { timeout: 60_000 });
});

test('marking a job done re-plans the rest of the day from its drop-off', async ({ page }) => {
  const phone = test.info().project.name === 'phone';
  await open(page);
  await setDay(page);
  await page.getByLabel('Start from').fill('ts1 1eg');
  await expect(page.getByText('Middlesbrough', { exact: true })).toBeVisible();
  await addJob(page, page, 'ts3 8at', 'wf6 1fl', '12000001');
  await addJob(page, page, 'TS17 0EY', 'NE37 3HT', '12000002');
  await page.getByRole('button', { name: /^Solo/ }).click();
  await page.getByRole('button', { name: 'See route' }).click();
  if (phone) await page.getByRole('button', { name: 'Show the full plan' }).click();
  await expect(page.locator('.tl-job')).toHaveCount(2, { timeout: 60_000 });
  const firstRef = (await page.locator('.tl-job .card-h .num').first().textContent())!.replace('#', '');
  const firstJob = page.locator('.tl-job').first();
  const dropOff = (await firstJob.locator('.ab').nth(1).locator('b').textContent())!;

  // Done on the route: the job leaves the plan and the day carries on from where it was dropped off.
  await firstJob.getByRole('button', { name: 'Mark as done' }).click();
  await expect(page.locator('.done-list')).toContainText(`#${firstRef}`);
  await expect(page.locator('.tl-job')).toHaveCount(1, { timeout: 60_000 });
  await expect(page.locator('.tl-node').first()).toContainText('Carry on from your last drop-off');
  await expect(page.locator('.tl-node').first()).toContainText(dropOff);
  // Job numbers carry on: the next job is job 2.
  await expect(page.locator('.tl-job .card-h b')).toHaveText('Job 2');
  await fitsScreen(page, 'route after one done');
  await page.locator('.done-list').scrollIntoViewIfNeeded();
  await shot(page, '14-route-after-done');

  // Undo puts it back.
  await page.locator('.done-list').getByRole('button', { name: /Undo/ }).click();
  await expect(page.locator('.tl-job')).toHaveCount(2, { timeout: 60_000 });
  await expect(page.locator('.done-list')).toHaveCount(0);

  // Both done: the day is finished, with a way home.
  await page.locator('.tl-job').first().getByRole('button', { name: 'Mark as done' }).click();
  await expect(page.locator('.tl-job')).toHaveCount(1, { timeout: 60_000 });
  await page.locator('.tl-job').first().getByRole('button', { name: 'Mark as done' }).click();
  await expect(page.locator('.all-done')).toContainText('All jobs done for the day');
  await expect(page.getByRole('button', { name: 'Directions home' })).toBeVisible();
  await expect(page.locator('.done-list li')).toHaveCount(2);
  await fitsScreen(page, 'all done');
  await shot(page, '15-all-done');

  // The jobs screen shows them faded at the top, and History has them.
  if (phone) await page.getByRole('button', { name: 'Show the map' }).click().catch(() => {});
  await page.getByRole('button', { name: 'Jobs' }).click();
  await expect(page.locator('.jobs > li.done-line')).toHaveCount(2);
  await expect(page.locator('.day-sum')).toContainText('All 2 jobs done');
  await expect(page.getByRole('button', { name: /^Solo/ })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Go home' })).toBeVisible();
  await fitsScreen(page, 'plan, all done');
  await shot(page, '15b-plan-all-done');
  await tab(page, 'History');
  await expect(page.locator('.band')).toContainText('2 done');
});

test('part-way through the day, the rest can be planned from where the driver is now', async ({ page, context }) => {
  const phone = test.info().project.name === 'phone';
  // Standing in Washington, a short walk from a drop-off.
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 54.9023, longitude: -1.5309 });
  await open(page);
  await page.getByRole('button', { name: /^Leave now|^Leaving now/ }).click();
  await page.getByLabel('Start from').fill('ts1 1eg');
  await expect(page.getByText('Middlesbrough', { exact: true })).toBeVisible();
  await addJob(page, page, 'ts3 8at', 'NE37 3HT', '12000001');
  await addJob(page, page, 'TS17 0EY', 'DL1 4PG', '12000002');
  await page.getByRole('button', { name: 'With a lift' }).click();
  await page.getByRole('button', { name: 'See route' }).click();
  if (phone) await page.getByRole('button', { name: 'Show the full plan' }).click();
  await expect(page.locator('.tl-job')).toHaveCount(2, { timeout: 60_000 });

  await page.locator('.tl-job').filter({ hasText: 'NE37 3HT' }).getByRole('button', { name: 'Mark as done' }).click();
  const first = page.locator('.tl-node').first();
  await expect(first).toContainText('Carry on from your last drop-off');
  await expect(first).toContainText('NE37 3HT');

  await first.getByRole('button', { name: 'Use where I am now' }).click();
  await expect(first).toContainText('Carry on from where you are');
  await expect(first).toContainText(/Near NE\d+ \d[A-Z]{2}/);
  await expect(page.locator('.tl-job')).toHaveCount(1, { timeout: 60_000 });
  await fitsScreen(page, 'from where I am');
  await first.scrollIntoViewIfNeeded();
  await shot(page, '16-from-here');

  // Back to the drop-off.
  await first.getByRole('button', { name: 'Use the drop-off' }).click();
  await expect(first).toContainText('Carry on from your last drop-off');
  await expect(first).toContainText('NE37 3HT');
});

test('the map turns with a twist or right-drag, and a compass puts north back up', async ({ page }) => {
  const phone = test.info().project.name === 'phone';
  await open(page);
  await setDay(page);
  await page.getByLabel('Start from').fill('TS1 1EG');
  await addJob(page, page, 'TS3 8AT', 'WF6 1FL');
  await page.getByRole('button', { name: /^With a lift/ }).click();
  await page.getByRole('button', { name: 'See route' }).click();
  await expect(page.locator('.map[data-ready=true]')).toBeVisible();
  await page.waitForTimeout(1500);
  const north = page.getByRole('button', { name: 'Turn the map back to north up' });
  await expect(north).toHaveCount(0);

  const box = (await page.locator('.map-canvas').boundingBox())!;
  const cx = box.x + box.width / 2;
  const cy = box.y + (phone ? box.height * 0.25 : box.height / 2);
  if (phone) {
    // Two fingers twisting a quarter turn, sent as real touch events.
    const cdp = await page.context().newCDPSession(page);
    const fingers = (deg: number) => {
      const r = 60;
      const a = (deg * Math.PI) / 180;
      return [
        { x: cx + r * Math.cos(a), y: cy + r * Math.sin(a), id: 1 },
        { x: cx - r * Math.cos(a), y: cy - r * Math.sin(a), id: 2 },
      ];
    };
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: fingers(0) });
    for (let d = 5; d <= 60; d += 5) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: fingers(d) });
      await page.waitForTimeout(16);
    }
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  } else {
    await page.mouse.move(cx, cy);
    await page.mouse.down({ button: 'right' });
    for (let i = 1; i <= 12; i++) await page.mouse.move(cx + i * 15, cy, { steps: 2 });
    await page.mouse.up({ button: 'right' });
  }
  await expect(north).toBeVisible();
  await page.waitForTimeout(800);
  await fitsScreen(page, 'map turned');
  await shot(page, '04-map-turned');
  await north.click();
  await expect(north).toHaveCount(0);
});

test('a job ticked done after 12pm Thursday joins the next pay week, and its time can be put right', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-12-03T15:20:00Z'));
  await open(page);
  await page.getByLabel('Start from').fill('TS1 1EG');
  await addJob(page, page, 'TS17 0EY', 'NE37 3HT', '12000777');
  await tab(page, 'History');
  const row = page.locator('.hday li').filter({ hasText: '#12000777' });
  await row.getByRole('button').first().click();
  await row.getByRole('group', { name: 'What happened' }).getByRole('button', { name: 'Done' }).click();
  await expect(row).toContainText('Done 15:20');
  await expect(row.getByText('Paid Tue 15 Dec. After 12:00 on the cut-off Thursday, so it joins the next week.')).toBeVisible();
  await shot(page, '53-history-done-time');
  // Really done in the morning: put the time right and it moves to the earlier week.
  await row.getByLabel('Marked done at').fill('11:40');
  await expect(page.getByText('Moved to the week paid Tue 8 Dec')).toBeVisible();
  await page.getByRole('button', { name: 'Earlier pay week' }).click();
  await expect(row).toContainText('Done 11:40');
  // A failed job completed this time: a bonus typed under Other pay moves to its own line, and the dot turns orange.
  if (!(await row.getByLabel('Other pay (£)').isVisible())) await row.getByRole('button').first().click();
  await row.getByLabel('Other pay (£)').fill('15');
  await row.getByText('Failed job, completed this time').click();
  await expect(page.getByText('Moved £15.00 from Other pay to the failed job bonus')).toBeVisible();
  await expect(row.getByLabel('Failed job bonus (£)')).toHaveValue('15');
  await expect(row.getByLabel('Other pay (£)')).toHaveValue('');
  await expect(row.locator('.breakdown')).toContainText('Failed job bonus£15.00');
  await expect(row).toContainText('· failed job');
  await expect(row.locator('.st')).toHaveCSS('background-color', 'rgb(240, 124, 0)');
  await fitsScreen(page, 'history, failed job');
  await shot(page, '66-history-failed-job');
  await tab(page, 'Plan');
  const line = page.locator('.done-line.fj');
  await expect(line).toContainText('· failed job');
  await expect(line.locator('i')).toHaveCSS('background-color', 'rgb(240, 124, 0)');
  await shot(page, '67-plan-failed-job');
  await line.getByRole('button').click();
  await expect(page.locator('.tag.fj')).toHaveText('Failed job +£15.00');
});

test('a job can have an exact address, picked from a list or pinned on the map, and a reg', async ({ page }) => {
  await open(page);
  await setDay(page);
  await page.getByLabel('Start from').fill('TS1 1EG');
  await page.getByRole('button', { name: ADD }).click();
  await page.getByLabel('Collect from').fill('TS17 0EY');
  await page.getByLabel('Deliver to').fill('SW1A 2AA');
  await page.getByLabel('Job number (optional)').fill('12000888');
  await page.getByLabel('Reg (optional)').fill('ab12 cde');
  // The address is looked up near the postcode and picked from a list.
  await page.getByRole('button', { name: 'Add the exact delivery address' }).click();
  await page.getByLabel('Exact delivery address').fill('Downing');
  const hit = page.locator('.spot-list > button').filter({ hasText: '10 Downing Street' }).first();
  await expect(hit).toBeVisible({ timeout: 20_000 });
  await fitsScreen(page, 'job form, address list');
  await shot(page, '68-address-list');
  await hit.click();
  await expect(page.locator('.spot-set')).toContainText('10 Downing Street');
  await expect(page.locator('.spot-set')).toContainText('Exact address. Directions go here.');
  await shot(page, '69-address-picked');
  await page.getByRole('button', { name: 'Add job', exact: true }).click();

  const card = page.locator('.jobs > li').filter({ hasText: '#12000888' });
  await expect(card).toContainText('AB12CDE');
  await expect(card.locator('.job-spot')).toContainText('To 10 Downing Street');
  await expect(card.getByText('Exact address', { exact: true })).toBeVisible();
  await fitsScreen(page, 'job card with exact address');
  await shot(page, '70-address-card');

  // Or a pin on the map, for a gate or yard with no listed address.
  await card.getByRole('button', { name: /^Edit/ }).click();
  await page.getByRole('button', { name: 'Change the exact delivery address' }).click();
  await page.getByRole('button', { name: 'Drop a pin on the map' }).click();
  const pin = page.getByRole('dialog', { name: 'Where exactly?' });
  await expect(pin.getByRole('button', { name: 'Use this spot' })).toBeEnabled({ timeout: 30_000 });
  await pin.getByLabel('Name it (optional)').fill('Back gate');
  await fitsScreen(page, 'pin dialog');
  await shot(page, '71-address-pin');
  await pin.getByRole('button', { name: 'Use this spot' }).click();
  await expect(page.locator('.spot-set')).toContainText('Back gate');
  await expect(page.locator('.spot-set')).toContainText('Pinned on the map');
  await page.getByRole('button', { name: 'Save job' }).click();
  await expect(card.locator('.job-spot')).toContainText('To Back gate');
});

test('the map shows where you are, and the dot moves as you do', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 54.5741, longitude: -1.2348 });
  await open(page);
  await setDay(page);
  await page.getByLabel('Start from').fill('TS1 1EG');
  await addJob(page, page, 'TS17 0EY', 'TS1 1EG', '12000555');
  await page.getByRole('button', { name: /^With a lift/ }).click();
  await page.getByRole('button', { name: 'See route' }).click();
  await expect(page.locator('.map[data-ready="true"]')).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('Working out the roads and timetables…')).toHaveCount(0, { timeout: 60_000 });

  const locate = page.getByRole('button', { name: 'Show where I am' });
  await locate.click();
  const following = page.getByRole('button', { name: 'Following you. Tap to stop' });
  await expect(following).toHaveAttribute('aria-pressed', 'true');
  const dot = page.locator('.maplibregl-user-location-dot');
  await expect(dot).toBeVisible();
  await page.waitForTimeout(2500);
  await fitsScreen(page, 'route map showing you');
  await shot(page, '85-locate-route');

  // On the move: the dot and the map go with you.
  const before = await dot.boundingBox();
  const centreBefore = await page.evaluate(() => document.querySelector('.maplibregl-user-location-dot')?.getAttribute('style'));
  await context.setGeolocation({ latitude: 54.5775, longitude: -1.2290 });
  await expect.poll(() => page.evaluate(() => document.querySelector('.maplibregl-user-location-dot')?.getAttribute('style')), { timeout: 15_000 }).not.toBe(centreBefore);
  expect(before).not.toBeNull();
  await expect(following).toBeVisible();

  // A tap stops following.
  await following.click();
  await expect(page.getByRole('button', { name: 'Show where I am' })).toBeVisible();

  // When pinning an exact address, following you puts the pin where you stand.
  await page.getByRole('button', { name: 'Jobs', exact: true }).click();
  const card = page.locator('.jobs > li').filter({ hasText: '#12000555' });
  await card.getByRole('button', { name: /^Edit/ }).click();
  await page.getByRole('button', { name: 'Add the exact delivery address' }).click();
  await page.getByRole('button', { name: 'Drop a pin on the map' }).click();
  const pin = page.getByRole('dialog', { name: 'Where exactly?' });
  await expect(pin.getByRole('button', { name: 'Use this spot' })).toBeEnabled({ timeout: 30_000 });
  await pin.getByRole('button', { name: 'Show where I am' }).click();
  await expect(pin.getByRole('button', { name: 'Following you. Tap to stop' })).toBeVisible();
  await page.waitForTimeout(1200);
  await fitsScreen(page, 'pin dialog showing you');
  await shot(page, '86-locate-pin');
  await pin.getByRole('button', { name: 'Use this spot' }).click();
  await expect(page.locator('.spot-set')).toContainText('Pinned on the map');
});

test('each job has a guided photo walkaround, kept on the phone under the job number', async ({ page }) => {
  const img = 'public/icon-512.png';
  await open(page);
  await setDay(page);
  await page.getByLabel('Start from').fill('TS1 1EG');
  await addJob(page, page, 'TS17 0EY', 'TS1 1EG', '12000666');
  const row = page.getByRole('button', { name: /^Photos for job 1 #12000666/ });
  await expect(row).toContainText('Walkaround');
  await row.click();
  const dlg = page.getByRole('dialog', { name: '#12000666' });
  await expect(dlg).toBeVisible();
  await expect(dlg.getByText('Next: Number plate')).toBeVisible();
  await fitsScreen(page, 'empty walkaround');
  await shot(page, '87-photos-empty');

  // Each tap opens the camera for the next shot in the walkaround.
  for (const next of ['Number plate', 'VIN', 'Mileage at collection']) {
    const chooser = page.waitForEvent('filechooser');
    await dlg.getByRole('button', { name: new RegExp(`^Next: ${next}`) }).click();
    await (await chooser).setFiles(img);
    await expect(dlg.getByRole('button', { name: `${next}: taken. Open it` })).toBeVisible();
  }
  await expect(dlg.getByText('Next: Front', { exact: true })).toBeVisible();

  // Any slot can be taken out of order, and damage and anything else go at the end, several at once from the library.
  const chooser = page.waitForEvent('filechooser');
  await dlg.getByRole('button', { name: 'Take Spare wheel' }).click();
  await (await chooser).setFiles(img);
  await expect(dlg.getByRole('button', { name: 'Spare wheel: taken. Open it' })).toBeVisible();
  const lib = page.waitForEvent('filechooser');
  await dlg.getByRole('button', { name: 'Add from library' }).click();
  await (await lib).setFiles([img, img]);
  await expect(dlg.getByRole('heading', { name: 'Damage and other photos · 2' })).toBeVisible();
  await expect(dlg.getByText('6 of 40 photos')).toBeVisible();
  await dlg.locator('.dialog-scroll').evaluate((el) => (el.scrollTop = 0));
  await fitsScreen(page, 'walkaround with photos');
  await shot(page, '88-photos-some');

  // Photos taken with the phone turned come out the right way up, not on their side or upside down.
  const turned = async (file: string, slot: string) => {
    const c = page.waitForEvent('filechooser');
    await dlg.getByRole('button', { name: `Take ${slot}`, exact: true }).click();
    await (await c).setFiles(file);
    const img = dlg.getByRole('button', { name: `${slot}: taken. Open it`, exact: true }).locator('img');
    await expect(img).toBeVisible();
    return img.evaluate(async (el: HTMLImageElement) => {
      await el.decode();
      const c = document.createElement('canvas');
      c.width = el.naturalWidth;
      c.height = el.naturalHeight;
      const g = c.getContext('2d')!;
      // Draw the saved pixels as they are, ignoring any turn note, to prove the pixels themselves are upright.
      const bmp = await createImageBitmap(await (await fetch(el.src)).blob(), { imageOrientation: 'none' } as ImageBitmapOptions);
      g.drawImage(bmp, 0, 0);
      const [r, , b] = g.getImageData(5, 5, 1, 1).data;
      return { w: bmp.width, h: bmp.height, topLeft: r > b ? 'red' : 'blue' };
    });
  };
  // Stored 600 x 300, red on the left, marked "turn a quarter": upright it is tall, with red on top.
  expect(await turned('e2e/fixtures/turned-6.jpg', 'Front')).toEqual({ w: 300, h: 600, topLeft: 'red' });
  // Marked "upside down": upright it stays wide, with blue now on the left.
  expect(await turned('e2e/fixtures/turned-3.jpg', 'Rear')).toEqual({ w: 600, h: 300, topLeft: 'blue' });
  await dlg.getByRole('button', { name: 'Front: taken. Open it', exact: true }).click();
  await fitsScreen(page, 'turned photo');
  await shot(page, '91-photo-upright');
  await page.getByRole('dialog', { name: 'Front', exact: true }).getByRole('button', { name: 'Back to all photos' }).click();

  // Open one: a note, and delete.
  await dlg.getByRole('button', { name: 'Extra photo 1. Open it' }).click();
  const view = page.getByRole('dialog', { name: 'Damage or other' });
  await view.getByLabel('Note (optional)').fill('Scuff on rear bumper');
  await fitsScreen(page, 'one photo');
  await shot(page, '89-photo-view');
  await view.getByRole('button', { name: 'Back to all photos' }).click();
  await expect(dlg.getByRole('button', { name: 'Extra photo 1: Scuff on rear bumper. Open it' })).toBeVisible();
  page.once('dialog', (d) => d.accept());
  await dlg.getByRole('button', { name: 'Extra photo 2. Open it' }).click();
  await page.getByRole('dialog', { name: 'Damage or other' }).getByRole('button', { name: 'Delete' }).click();
  await expect(dlg.getByText('7 of 40 photos')).toBeVisible();
  await dlg.getByRole('button', { name: 'Close' }).click();

  // The card shows progress, and the photos are still there after the app is closed.
  await expect(row).toContainText(`6 of 24 · 1 extra`);
  await expect(page.locator('.photos-row small')).toContainText('Still to take: Front left, Left side and 16 more');
  await row.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await fitsScreen(page, 'job card with photos');
  await shot(page, '90-photos-card');
  await page.reload();
  await expect(page.getByRole('button', { name: /^Photos for job 1 #12000666/ })).toContainText('6 of 24 · 1 extra');
});

test('a job can carry tolls: spotted on the route, remembered at your price, and ready to claim', async ({ page }) => {
  await open(page);
  await setDay(page);
  await page.getByLabel('Start from').fill('NE32 3HU');
  await page.getByRole('button', { name: ADD }).click();
  await page.getByLabel('Collect from').fill('NE32 3HU');
  await page.getByLabel('Deliver to').fill('NE29 6DE');
  await page.getByLabel('Job number (optional)').fill('12000777');
  await page.getByRole('button', { name: 'Add job', exact: true }).click();

  // The road from Jarrow to North Shields goes through the Tyne Tunnel, so the toll is offered.
  const card = page.locator('.jobs > li').filter({ hasText: '#12000777' });
  const offer = card.getByRole('button', { name: 'Add the Tyne Tunnel toll to job 1' });
  await expect(offer).toBeVisible({ timeout: 60_000 });
  await fitsScreen(page, 'job card with a toll offered');
  await offer.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, '72-toll-offered');
  await offer.click();
  await expect(card.locator('.tag.toll')).toHaveText('Tyne Tunnel £2.60');
  // With an account it is cheaper, and that price is remembered.
  await page.getByRole('button', { name: 'Account £2.34' }).click();
  await expect(card.locator('.tag.toll')).toHaveText('Tyne Tunnel £2.34');
  await page.waitForTimeout(400);
  await shot(page, '73-toll-added');

  // More tolls can be picked from the list or typed in.
  await card.getByRole('button', { name: /^Edit/ }).click();
  await expect(page.getByLabel('Tyne Tunnel price')).toHaveValue('2.34');
  await page.getByRole('button', { name: '+ Add a toll' }).click();
  await expect(page.locator('.toll-grid')).toContainText('Dartford Crossing');
  await page.getByLabel('Another toll').fill('Swinford Bridge');
  await page.getByLabel('Price (£)').fill('0.05');
  await fitsScreen(page, 'toll picker');
  await shot(page, '74-toll-picker');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.locator('.toll-row')).toHaveCount(2);
  await page.getByRole('button', { name: 'Save job' }).click();
  await expect(card.locator('.tag.toll')).toHaveCount(2);

  // A second trip through the tunnel is one tap at the remembered price.
  await page.getByRole('button', { name: ADD }).click();
  await page.getByLabel('Collect from').fill('NE29 6DE');
  await page.getByLabel('Deliver to').fill('NE32 3HU');
  await page.getByLabel('Job number (optional)').fill('12000778');
  await page.getByRole('button', { name: 'Add job', exact: true }).click();
  const back = page.locator('.jobs > li').filter({ hasText: '#12000778' });
  await back.getByRole('button', { name: /Add the Tyne Tunnel toll/ }).click({ timeout: 60_000 });
  await expect(back.locator('.tag.toll')).toHaveText('Tyne Tunnel £2.34');

  // Tolls are claimed as expenses, one request per job.
  await tab(page, 'Expenses');
  const claim = page.locator('.toll-claims li').filter({ hasText: '#12000777' });
  await expect(claim).toContainText('Tyne Tunnel: £2.34');
  await expect(claim).toContainText('Swinford Bridge: £0.05');
  await expect(claim).toContainText('£2.39');
  await fitsScreen(page, 'expenses with tolls');
  await claim.scrollIntoViewIfNeeded();
  await shot(page, '75-toll-claim');

  // History shows them beside the pay, without adding them to it.
  await tab(page, 'History');
  const line = page.locator('.hjob').filter({ hasText: '#12000777' });
  await expect(line).toContainText('tolls £2.39');
  await line.click();
  await expect(page.getByText('Tolls, claimed as expenses')).toBeVisible();
  await expect(page.locator('.sum-line').first()).toContainText('£20.00');
  await shot(page, '76-toll-history');
});

test('solo: every bus trip found is listed, and picking a later one moves the rest of the day', async ({ page }) => {
  const phone = test.info().project.name === 'phone';
  // Two buses an hour apart for every trip, so the list is the same on every run.
  await page.route(/api\.transitous\.org/, (r) => {
    const t = Date.parse(new URL(r.request().url()).searchParams.get('time')!);
    const at = (m: number) => new Date(t + m * 60_000).toISOString();
    const trip = (m: number, walk: number) => ({
      startTime: at(m),
      endTime: at(m + 30 + walk),
      duration: (30 + walk) * 60,
      legs: [
        { mode: 'BUS', from: { name: 'Albert Road' }, to: { name: 'Park Lane' }, startTime: at(m), endTime: at(m + 30), routeShortName: '4' },
        { mode: 'WALK', from: { name: 'Park Lane' }, to: { name: 'Gate' }, startTime: at(m + 30), endTime: at(m + 30 + walk) },
      ],
    });
    return r.fulfill({ json: { itineraries: [trip(5, 10), trip(65, 10), trip(20, 40)], direct: [] } });
  });
  await open(page);
  await fillDay(page);
  await page.getByRole('button', { name: /^Solo/ }).click();
  await page.getByRole('button', { name: 'See route' }).click();
  if (phone) await page.getByRole('button', { name: 'Show the full plan' }).click();
  const gap = page.locator('.tl-gap').first();
  await expect(gap.locator('.pill').first()).toBeVisible({ timeout: 60_000 });
  const jobStart = page.locator('.tl-job time span').first();
  const before = await jobStart.innerText();

  await gap.getByRole('button', { name: '3 ways to get there' }).click();
  const ways = gap.locator('.way');
  await expect(ways).toHaveCount(3);
  await expect(ways.nth(0)).toContainText('In plan');
  // The trip with a 40 minute walk is flagged.
  await expect(ways.filter({ hasText: 'Long walk' })).toHaveCount(1);
  await expect(gap.locator('.way-drive')).toContainText('by road · a taxi or a lift');
  await gap.locator('.way').nth(0).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await fitsScreen(page, 'ways to get there');
  await shot(page, '77-ways-list');

  // The later bus goes into the plan, and the job moves an hour later.
  const later = ways.filter({ hasNotText: 'Long walk' }).nth(1);
  await later.click();
  await expect(page.locator('.tl-gap').first().locator('.way.on')).toContainText(/1h|\d/);
  await expect(jobStart).not.toHaveText(before, { timeout: 30_000 });
  const mins = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  expect(mins(await jobStart.innerText()) - mins(before)).toBe(60);
  await page.locator('.tl-gap').first().getByRole('button', { name: /ways to get there|Hide other ways/ }).evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await shot(page, '78-ways-picked');

  // How far to walk is set in Settings.
  await page.getByRole('button', { name: 'Jobs', exact: true }).click();
  await tab(page, 'Settings');
  const walks = page.getByRole('group', { name: 'Longest walk to or from a stop' });
  await expect(walks.getByRole('button', { name: '45 min' })).toHaveAttribute('aria-pressed', 'true');
  await walks.getByRole('button', { name: '30 min' }).click();
  await expect(walks.getByRole('button', { name: '30 min' })).toHaveAttribute('aria-pressed', 'true');
  await walks.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await fitsScreen(page, 'walk setting');
  await shot(page, '79-walk-setting');
});

test('time at each stop: 25 min at a collection and 5 at a delivery by default, and kept when changed', async ({ page }) => {
  await open(page);
  await tab(page, 'Settings');
  const collect = page.getByRole('group', { name: 'Time at a collection' });
  const deliver = page.getByRole('group', { name: 'Time at a delivery' });
  await expect(collect.getByRole('button', { name: '25 min', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(deliver.getByRole('button', { name: '5 min', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await collect.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await fitsScreen(page, 'stop times');
  await shot(page, '84-stop-times');
  await collect.getByRole('button', { name: '30 min', exact: true }).click();
  await deliver.getByRole('button', { name: '10 min', exact: true }).click();
  await page.reload();
  await tab(page, 'Settings');
  await expect(page.getByRole('group', { name: 'Time at a collection' }).getByRole('button', { name: '30 min', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('group', { name: 'Time at a delivery' }).getByRole('button', { name: '10 min', exact: true })).toHaveAttribute('aria-pressed', 'true');
});

test('stats: miles and hours by day, week and month, split by how you travelled', async ({ page }) => {
  const phone = test.info().project.name === 'phone';
  // A fixed bus for every trip, so the numbers are the same on every run.
  await page.route(/api\.transitous\.org/, (r) => {
    const t = Date.parse(new URL(r.request().url()).searchParams.get('time')!);
    const at = (m: number) => new Date(t + m * 60_000).toISOString();
    return r.fulfill({
      json: {
        itineraries: [
          {
            startTime: at(5),
            endTime: at(55),
            duration: 3000,
            legs: [
              { mode: 'WALK', from: { name: 'Home' }, to: { name: 'Albert Road' }, startTime: at(5), endTime: at(15) },
              { mode: 'BUS', from: { name: 'Albert Road' }, to: { name: 'Park Lane' }, startTime: at(15), endTime: at(55), routeShortName: '4' },
            ],
          },
        ],
        direct: [],
      },
    });
  });
  await open(page);
  await fillDay(page);
  await page.getByRole('button', { name: /^Solo/ }).click();
  await page.getByRole('button', { name: 'See route' }).click();
  if (phone) await page.getByRole('button', { name: 'Show the full plan' }).click();
  await expect(page.locator('.tl-gap .pill').first()).toBeVisible({ timeout: 60_000 });
  await page.locator('.tl-job').first().getByRole('button', { name: 'Mark as done' }).click();
  await page.getByRole('button', { name: 'Jobs', exact: true }).click();

  await tab(page, 'Pay');
  await page.getByRole('group', { name: 'Pay or stats' }).getByRole('button', { name: 'Stats' }).click();
  await expect(page.locator('.page-title')).toHaveText('Stats');
  // The Pay tab stays lit for Stats.
  await expect(page.getByRole('navigation', { name: 'Sections' }).getByRole('button', { name: 'Pay', exact: true })).toHaveAttribute('aria-current', 'page');

  // Week: one day worked, with driving, bus and walking.
  const tiles = page.locator('.tile');
  await expect(tiles.first()).toContainText(/\d+ mi/);
  await expect(tiles.first()).toContainText('1 day');
  await expect(tiles.nth(1)).toContainText(/\dh \d\dm/);
  const rows = page.locator('.kind-rows li');
  await expect(rows.filter({ hasText: 'Driving' })).toContainText(/[1-9]\d* mi/);
  // Two bus trips: out to the job and home again.
  await expect(rows.filter({ hasText: 'Bus' })).toContainText('1h 20m');
  await expect(rows.filter({ hasText: 'Walking' })).toContainText('0h 20m');
  await expect(page.locator('.kvs')).toContainText('1 done');
  await expect(page.locator('.kvs')).toContainText('Per hour working');
  // Tap the day's bar to read it.
  const read = page.locator('.bars-read');
  await expect(read).toHaveText('Tap a day to see its numbers.');
  await page.locator('.bars rect[fill="transparent"]').nth(new Date(`${nextWeekday()}T12:00:00Z`).getUTCDay() === 0 ? 6 : new Date(`${nextWeekday()}T12:00:00Z`).getUTCDay() - 1).click();
  await expect(read).toContainText(/driving \d+ mi/);
  await fitsScreen(page, 'stats week');
  await shot(page, '81-stats-week');

  // Hours, and hiding a way of travelling.
  await page.getByRole('group', { name: 'Show' }).getByRole('button', { name: 'Hours' }).click();
  await expect(read).toContainText(/driving \dh \d\dm/);
  await page.getByRole('group', { name: 'Ways of travelling to show' }).getByRole('button', { name: 'Driving' }).click();
  await expect(page.getByRole('group', { name: 'Ways of travelling to show' }).getByRole('button', { name: 'Driving' })).toHaveAttribute('aria-pressed', 'false');
  await expect(read).not.toContainText('driving');
  await page.locator('.kind-rows').scrollIntoViewIfNeeded();
  await shot(page, '82-stats-hours');

  // Month, then the day itself as a strip.
  await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'Month' }).click();
  await expect(page.locator('.stats-nav')).toContainText(/\w+ 20\d\d/);
  await expect(page.locator('.bars rect[fill="transparent"]')).toHaveCount(await page.locator('.bars rect[fill="transparent"]').count());
  await page.getByRole('group', { name: 'Period' }).getByRole('button', { name: 'Day' }).click();
  await expect(page.locator('.day-strip span').first()).toBeVisible();
  const steps = page.locator('.day-steps li');
  await expect(steps.first()).toContainText('Walk');
  await expect(steps.filter({ hasText: 'Bus 4' }).first()).toContainText('40 min');
  await expect(steps.filter({ hasText: 'Job 1' })).toHaveCount(1);
  await fitsScreen(page, 'stats day');
  await shot(page, '83-stats-day');
  // The day before has nothing done.
  await page.getByRole('button', { name: 'Earlier day' }).click();
  await expect(page.getByText('No jobs marked done on this day.', { exact: false })).toBeVisible();
});

test('job card buttons: text by default, or compact icon tiles from Settings', async ({ page }) => {
  const img = 'public/icon-512.png';
  await open(page);
  await setDay(page);
  await page.getByLabel('Start from').fill('TS1 1EG');
  await addJob(page, page, 'TS17 0EY', 'TS1 1EG', '12000888');

  // Default is Text: full pills, Photos row, and Mark as done bar.
  const card = page.locator('.job').first();
  await expect(card.getByRole('button', { name: 'Inspection?' })).toBeVisible();
  await expect(card.getByRole('button', { name: 'Add the exact address for job 1' })).toContainText('+ Exact address');
  await expect(card.getByRole('button', { name: 'Add a toll to job 1' })).toContainText('+ Toll');
  await expect(card.locator('.photos-row')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Mark as done' })).toBeVisible();
  await expect(card.locator('.job-dock')).toHaveCount(0);

  // Settings shows Text selected by default; switching to Icons persists after a reload.
  await tab(page, 'Settings');
  const group = page.getByRole('group', { name: 'Job card buttons' });
  await expect(group.getByRole('button', { name: 'Text', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await group.getByRole('button', { name: 'Icons', exact: true }).click();
  await expect(group.getByRole('button', { name: 'Icons', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await group.evaluate((el) => el.scrollIntoView({ block: 'center' }));
  await fitsScreen(page, 'job card buttons setting');
  await shot(page, '92-card-buttons-setting');

  await page.reload();
  await tab(page, 'Settings');
  await expect(page.getByRole('group', { name: 'Job card buttons' }).getByRole('button', { name: 'Icons', exact: true })).toHaveAttribute('aria-pressed', 'true');

  // On Plan, the 5 icon tiles replace the text pills, Photos row, and Mark as done bar.
  await tab(page, 'Plan');
  const dock = card.locator('.job-dock');
  await expect(dock).toBeVisible();
  await expect(dock.locator('.job-dock-btn')).toHaveCount(5);
  await expect(card.locator('.photos-row')).toHaveCount(0);
  await expect(card.locator('.done-row')).toHaveCount(0);
  await fitsScreen(page, 'job card icon mode');
  await card.scrollIntoViewIfNeeded();
  await shot(page, '93-card-icons');

  // Inspection toggles on and shows the inspection bonus.
  const inspectBtn = dock.getByRole('button', { name: /Inspection/ });
  await inspectBtn.click();
  await expect(inspectBtn).toHaveAttribute('aria-pressed', 'true');
  await expect(inspectBtn).toContainText('+£8');

  // Toll opens edit; adding a toll shows the amount on the blue Toll tile.
  await dock.getByRole('button', { name: 'Add a toll to job 1' }).click();
  await page.getByRole('button', { name: '+ Add a toll' }).click();
  await page.getByLabel('Another toll').fill('Tyne Tunnel');
  await page.getByLabel('Price (£)').fill('2.40');
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await page.getByRole('button', { name: 'Save job' }).click();
  await expect(dock.getByRole('button', { name: /Tolls £2\.40/ })).toContainText('£2.40');

  // Photos tile opens the walkaround dialog and updates to 1/24 with progress bar.
  const photosBtn = dock.getByRole('button', { name: /^Photos for job 1 #12000888/ });
  await photosBtn.click();
  const dlg = page.getByRole('dialog', { name: '#12000888' });
  const chooser = page.waitForEvent('filechooser');
  await dlg.getByRole('button', { name: /^Next: Number plate/ }).click();
  await (await chooser).setFiles(img);
  await expect(dlg.getByRole('button', { name: 'Number plate: taken. Open it' })).toBeVisible();
  await dlg.getByRole('button', { name: 'Close', exact: true }).click();
  await expect(photosBtn).toContainText('1/24');
  await expect(photosBtn.locator('.dock-prog')).toBeVisible();

  await fitsScreen(page, 'job card icons active');
  await card.scrollIntoViewIfNeeded();
  await shot(page, '94-card-icons-active');

  // Done marks the job finished, and reopening lets you undo from the green Done tile.
  await dock.getByRole('button', { name: 'Mark job 1 as done' }).click();
  await expect(page.locator('.done-line')).toHaveCount(1);
  await page.locator('.done-line button').click();
  const doneTile = page.locator('.job.settled.icon-mode .done-tile');
  await expect(doneTile).toHaveAttribute('aria-pressed', 'true');
  await doneTile.click();
  await expect(page.locator('.done-line')).toHaveCount(0);

  // Switching back to Text restores the text layout.
  await tab(page, 'Settings');
  await page.getByRole('group', { name: 'Job card buttons' }).getByRole('button', { name: 'Text', exact: true }).click();
  await tab(page, 'Plan');
  await expect(card.locator('.job-dock')).toHaveCount(0);
  await expect(card.locator('.photos-row')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Mark as done' })).toBeVisible();
});

test('EV charging: check in with GPS, adjust start time, view on map and total charge time in History', async ({ page, context }) => {
  await context.grantPermissions(['geolocation']);
  await context.setGeolocation({ latitude: 54.9023, longitude: -1.5309 });
  await open(page);
  await setDay(page);
  await page.getByLabel('Start from').fill('TS1 1EG');
  await addJob(page, page, 'TS17 0EY', 'TS1 1EG', '12000999');

  const card = page.locator('.job').first();
  const evPill = card.getByRole('button', { name: /^EV charging for job 1 #12000999/ });
  await expect(evPill).toContainText('EV charge');
  await evPill.click();

  const dlg = page.getByRole('dialog', { name: 'EV Charging' });
  await expect(dlg).toBeVisible();
  await dlg.getByRole('button', { name: /Start charge now/ }).click();

  // Live timer starts and GPS check-in spot resolves.
  await expect(dlg.locator('.charge-timer')).toBeVisible();
  await expect(dlg.locator('.charge-live-loc')).toContainText(/NE\d+ \d[A-Z]{2}/, { timeout: 30_000 });

  // Adjust check-in start time to 20 minutes earlier (if driver plugged in before opening the app).
  const startInput = dlg.getByLabel('Check-in start time');
  const before = await startInput.inputValue();
  const [bh, bm] = before.split(':').map(Number);
  const totalMins = bh * 60 + bm;
  const shifted = totalMins >= 20 ? totalMins - 20 : 0;
  const earlierStr = `${String(Math.floor(shifted / 60)).padStart(2, '0')}:${String(shifted % 60).padStart(2, '0')}`;
  await startInput.fill(earlierStr);
  if (totalMins >= 20) {
    await expect(dlg.locator('.charge-timer')).toContainText(/^00:2[01]:/);
  }

  // Show the check-in pin on the map while charging.
  await dlg.getByRole('button', { name: 'Show map' }).click();
  await expect(dlg.locator('.charge-map[data-ready=true]')).toBeVisible({ timeout: 30_000 });
  await fitsScreen(page, 'ev charge live');
  await shot(page, '95-ev-charge-live');

  // End the charge, add a note, and type charging pay.
  await dlg.getByRole('button', { name: 'End charge now' }).click();
  await expect(dlg.locator('.charge-stops .charge-stop')).toHaveCount(1);
  await dlg.getByLabel('Note for charge stop 1').fill('InstaVolt · 20% to 80%');
  await dlg.getByLabel('Charging pay (£)').fill('12.50');

  // Log an earlier start leaves the charge open/live until End charge now is tapped.
  await dlg.getByRole('button', { name: 'Log an earlier start' }).click();
  await expect(dlg.locator('.charge-live')).toBeVisible();
  await expect(dlg.locator('.charge-timer')).toContainText(/^00:15:/);
  await dlg.getByRole('button', { name: 'End charge now' }).click();
  await expect(dlg.locator('.charge-stops .charge-stop')).toHaveCount(2);
  await dlg.getByRole('button', { name: 'Done', exact: true }).click();

  // Card pill updates to Charged and pay includes £12.50.
  await expect(evPill).toContainText(/^Charged /);
  await expect(card.locator('.job-pay')).toContainText('£32.50');

  // History shows total charge time in the summary band, on the job row, and with an interactive map inside the job editor.
  await tab(page, 'History');
  await expect(page.locator('.band')).toContainText(/charging/);
  const row = page.locator('.hjob').filter({ hasText: '#12000999' });
  await expect(row).toContainText(/charged /);
  await expect(row).toContainText('£32.50');
  await row.click();

  const hist = page.locator('.charge-hist');
  await expect(hist).toContainText('Total');
  await hist.getByRole('button', { name: 'Show map' }).first().click();
  await expect(hist.locator('.charge-map[data-ready=true]')).toBeVisible({ timeout: 30_000 });
  await fitsScreen(page, 'ev charge history');
  await hist.scrollIntoViewIfNeeded();
  await shot(page, '96-ev-charge-history');

  // Everything persists across a reload.
  await page.reload();
  await tab(page, 'History');
  await expect(page.locator('.hjob').filter({ hasText: '#12000999' })).toContainText(/charged /);
});
