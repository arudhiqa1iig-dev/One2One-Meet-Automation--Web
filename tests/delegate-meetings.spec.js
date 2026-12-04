// @ts-check
const { test, expect } = require('@playwright/test');
const { FRONTEND, BOOKING_DELEGATES, loginDelegate, openBookableDay } = require('./utils/mr_lib');

const SENDER = BOOKING_DELEGATES.SENDER;
const RECEIVER = BOOKING_DELEGATES.RECEIVER;

test.describe('One2One Meet — Delegate Meetings (send / accept / reject)', () => {
  test.describe.configure({ mode: 'serial' });

  async function openBookingModalTargetingReceiver(senderPage) {
    expect(await openBookableDay(senderPage), 'a bookable slot ("Add Meeting") — is the booking window open?').toBe(true);
    const addButtons = senderPage.getByText('Add Meeting');
    await expect(addButtons.first()).toBeVisible({ timeout: 20000 });
    const count = await addButtons.count();
    for (let i = 0; i < count; i++) {
      await addButtons.nth(i).click();
      const meetingWithBox = senderPage.getByText('Select a delegate...', { exact: true });
      await meetingWithBox.click();
      const option = senderPage.locator('.react-select__menu').getByText(new RegExp(`${RECEIVER.name}|${RECEIVER.company}`)).first();
      if (await option.isVisible({ timeout: 5000 }).catch(() => false)) {
        await option.click();
        return;
      }
      await senderPage.keyboard.press('Escape').catch(() => {});
      await senderPage.getByRole('button', { name: 'Cancel' }).click({ timeout: 2000 }).catch(() => {});
      await senderPage.waitForTimeout(300);
    }
    throw new Error(`No open slot on ${SENDER.u}'s agenda currently offers ${RECEIVER.company} as a meeting target.`);
  }

  async function sendRequestToReceiver(senderPage) {
    await openBookingModalTargetingReceiver(senderPage);

    const cancelStaleBtn = senderPage.getByRole('button', { name: 'Cancel request' });
    if (await cancelStaleBtn.isVisible({ timeout: 2000 }).catch(() => false)) {
      await cancelStaleBtn.click();
      await senderPage.getByPlaceholder('Please provide a reason for cancellation...')
        .fill('PW automated test — clearing a stale outgoing request left over from exploratory testing.');
      await senderPage.getByRole('button', { name: 'Confirm Cancel' }).click();
      await expect(senderPage.getByText(/cancelled|canceled/i).first()).toBeVisible();
      await expect(senderPage.locator('[data-state="open"].fixed.inset-0')).toHaveCount(0, { timeout: 5000 });
      await senderPage.waitForTimeout(500);
      await openBookingModalTargetingReceiver(senderPage);
    }

    const bookBtn = senderPage.getByRole('button', { name: 'Book Meeting' });
    await bookBtn.scrollIntoViewIfNeeded();
    await bookBtn.click();
    const confirmBtn = senderPage.getByRole('button', { name: 'Confirm' });
    if (await confirmBtn.isVisible({ timeout: 3000 }).catch(() => false)) {
      await confirmBtn.click();
    }
    await expect(senderPage.getByText('Meeting booking request created successfully')).toBeVisible();
  }

  test('Everest Freight sends a meeting request to Himalayan Software and Himalayan Software accepts it', async ({ browser }) => {
    const senderContext = await browser.newContext();
    const receiverContext = await browser.newContext();

    const { page: senderPage } = await loginDelegate(senderContext, SENDER);
    await senderPage.goto(`${FRONTEND}/delegate/${SENDER.slug}/itinerary`, { waitUntil: 'networkidle' });
    await sendRequestToReceiver(senderPage);

    const { page: receiverPage } = await loginDelegate(receiverContext, RECEIVER);
    await receiverPage.goto(`${FRONTEND}/delegate/${RECEIVER.slug}/itinerary`, { waitUntil: 'networkidle' });

    const pendingCard = receiverPage.locator('div', { hasText: 'Requested By:' })
      .filter({ has: receiverPage.getByText(new RegExp(`${SENDER.name}|${SENDER.company}`)).first() })
      .filter({ has: receiverPage.getByRole('button', { name: 'Accept' }) })
      .last();
    await expect(pendingCard).toBeVisible();
    await pendingCard.getByRole('button', { name: 'Accept' }).click();

    await expect(receiverPage.getByText(/accepted|confirmed/i).first()).toBeVisible();

    await senderContext.close();
    await receiverContext.close();
  });

  test('Everest Freight sends a meeting request to Himalayan Software and Himalayan Software rejects it', async ({ browser }) => {
    const senderContext = await browser.newContext();
    const receiverContext = await browser.newContext();

    const { page: senderPage } = await loginDelegate(senderContext, SENDER);
    await senderPage.goto(`${FRONTEND}/delegate/${SENDER.slug}/itinerary`, { waitUntil: 'networkidle' });
    await sendRequestToReceiver(senderPage);

    const { page: receiverPage } = await loginDelegate(receiverContext, RECEIVER);
    await receiverPage.goto(`${FRONTEND}/delegate/${RECEIVER.slug}/itinerary`, { waitUntil: 'networkidle' });

    const pendingCard = receiverPage.locator('div', { hasText: 'Requested By:' })
      .filter({ has: receiverPage.getByText(new RegExp(`${SENDER.name}|${SENDER.company}`)).first() })
      .filter({ has: receiverPage.getByRole('button', { name: 'Reject' }) })
      .last();
    await expect(pendingCard).toBeVisible();
    await pendingCard.getByRole('button', { name: 'Reject' }).click();

    const reasonBox = receiverPage.getByPlaceholder(/reason/i);
    if (await reasonBox.isVisible({ timeout: 2000 }).catch(() => false)) {
      await reasonBox.fill('PW automated test — rejecting as part of formal spec coverage.');
      await receiverPage.getByRole('button', { name: /^Reject$|Confirm/ }).last().click();
    }

    await expect(receiverPage.getByText(/rejected|declined/i).first()).toBeVisible();

    await senderContext.close();
    await receiverContext.close();
  });
});
