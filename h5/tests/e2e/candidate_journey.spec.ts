import { expect, test, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const SCREENSHOT_DIR = path.resolve(process.cwd(), '../docs/screenshots');
fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    bodyScrollWidth: document.body.scrollWidth,
    rootFontSize: getComputedStyle(document.documentElement).fontSize,
  }));
  expect(
    metrics.scrollWidth,
    `[${label}] Horizontal overflow detected: scrollWidth=${metrics.scrollWidth} > clientWidth=${metrics.clientWidth} (rootFontSize=${metrics.rootFontSize})`,
  ).toBeLessThanOrEqual(metrics.clientWidth + 1);
  expect(
    metrics.bodyScrollWidth,
    `[${label}] Body overflow detected: bodyScrollWidth=${metrics.bodyScrollWidth} > clientWidth=${metrics.clientWidth}`,
  ).toBeLessThanOrEqual(metrics.clientWidth + 1);
}

async function assertAIBannerVisible(page: Page) {
  const banner = page.getByTestId('ai-identity-banner');
  await expect(banner).toBeVisible();
  await expect(banner).toContainText('本服务由 AI 提供 · 可随时转人工');
  const box = await banner.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.y).toBeGreaterThanOrEqual(-1);
  expect(box!.height).toBeGreaterThan(24);
}

test.describe('Task 2/5 Candidate H5 — End-to-End Acceptance Suite', () => {
  test('AC1 + AC2 + AC3 + AC4: Full E2E flow (QR channel -> consent gate -> 7/7 chat -> policy citation -> station booking -> reschedule/cancel -> 4 privacy rights & cache wipe)', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(String(err)));

    // --- AC1 & AC2: QR Channel Entry + Consent Gating + Decline Hotline ---
    let sessionCreateBody: Record<string, unknown> | null = null;
    page.on('request', (req) => {
      if (req.url().includes('/api/v1/agent/sessions') && req.method() === 'POST') {
        try {
          sessionCreateBody = JSON.parse(req.postData() || '{}');
        } catch {
          sessionCreateBody = null;
        }
      }
    });

    await page.goto('/?source_channel=poster_bj_01');
    await assertAIBannerVisible(page);
    await expect(page.getByTestId('source-channel-badge')).toContainText('poster_bj_01');

    // Measure First Contentful Paint (must be << 2000ms)
    const fcp = await page.evaluate(() => {
      const entry = performance.getEntriesByName('first-contentful-paint')[0];
      return entry ? entry.startTime : 0;
    });
    expect(fcp).toBeLessThan(2000);

    // Unchecked consent blocks entry
    const startBtn = page.getByTestId('start-apply-btn');
    await expect(startBtn).toBeDisabled();

    // Decline consent shows working consultation hotline fallback
    await page.getByTestId('decline-consent-btn').click();
    await expect(page.getByTestId('decline-hotline-panel')).toBeVisible();
    await expect(page.getByTestId('decline-call-link')).toHaveAttribute('href', 'tel:400-800-9527');

    // Tick consent & start -> verifies consent_version & consent_at submitted per Contract v1
    await page.getByTestId('consent-checkbox').check();
    await expect(startBtn).toBeEnabled();
    await startBtn.click();

    await expect(page.getByTestId('chat-page')).toBeVisible();
    await assertAIBannerVisible(page);
    expect(sessionCreateBody).not.toBeNull();
    expect(sessionCreateBody!['source_channel']).toBe('poster_bj_01');
    expect(sessionCreateBody!['consent_version']).toBe('v1.0');
    expect(String(sessionCreateBody!['consent_at'])).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    // --- Policy Q&A with Citation Badge & Non-Promise Disclaimer ---
    await page.getByTestId('chat-input').fill('请问薪资单价和结算政策是什么？');
    await page.getByTestId('chat-send-btn').click();
    await expect(page.getByTestId('policy-card')).toBeVisible();
    await expect(page.getByTestId('policy-card')).toContainText('2026城市骑手招募与计酬说明');
    await expect(page.getByTestId('policy-card')).toContainText('v2.4');
    await expect(page.getByTestId('policy-disclaimer')).toContainText('不构成收入或录用承诺');

    // --- Complete all 7 recruitment fields -> live x/7 progress -> Station Recommendations ---
    const answers = [
      '王测试 13800008000',
      '1995-08',
      '朝阳区望京街道',
      '全职骑手',
      '自带电动车',
      '本周内可到岗',
      '有1年外卖配送经验',
    ];
    for (let i = 0; i < answers.length; i += 1) {
      await page.getByTestId('chat-input').fill(answers[i]);
      await page.getByTestId('chat-send-btn').click();
      await expect(page.getByTestId('progress-count')).toHaveText(`${i + 1}/7`);
    }

    await expect(page.getByTestId('station-card-list')).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'chat-390px-complete.png'), fullPage: false });

    // --- Book first station slot -> Booking Result Page ---
    await page.getByTestId('book-slot-st-bj-wangjing').first().click();
    await expect(page.getByTestId('booking-page')).toBeVisible();
    await assertAIBannerVisible(page);
    await expect(page.getByTestId('booking-status-badge')).toContainText('面试预约成功');
    await expect(page.getByTestId('booking-nav-link')).toHaveAttribute('href', /uri\.amap\.com\/marker/);
    await expect(page.getByTestId('booking-virtual-call-btn')).toContainText('400-881-****');
    await expect(page.getByTestId('arrival-checklist')).toBeVisible();
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'booking-result-390px.png'), fullPage: true });

    // Reschedule to another slot
    const originalSlotText = await page.getByTestId('booking-slot-text').textContent();
    await page.getByTestId('booking-reschedule-btn').click();
    await expect(page.getByTestId('reschedule-panel')).toBeVisible();
    const otherSlot = page.locator('[data-testid="reschedule-slot-option"]:not([disabled])').first();
    await otherSlot.click();
    await expect(page.getByTestId('booking-toast')).toContainText('已改约至');
    const updatedSlotText = await page.getByTestId('booking-slot-text').textContent();
    expect(updatedSlotText).not.toBe(originalSlotText);

    // Cancel booking via native <dialog> confirmation
    await page.getByTestId('booking-cancel-btn').click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await page.getByTestId('confirm-dialog-confirm').click();
    await expect(page.getByTestId('booking-status-badge')).toContainText('已取消预约');

    // --- AC4: Privacy Self-Service Center (4 features + cache wipe on withdrawal) ---
    await page.getByTestId('banner-privacy-btn').click();
    await expect(page.getByTestId('privacy-page')).toBeVisible();
    await assertAIBannerVisible(page);

    // 1) View my info (masked PII)
    await expect(page.getByTestId('pv-name')).toHaveText('王**');
    await expect(page.getByTestId('pv-phone')).toHaveText('138****8000');
    await expect(page.getByTestId('pv-area')).toHaveText('朝阳区望京街道');

    // 2) Rectify my info
    await page.getByTestId('privacy-tab-rectify').click();
    await page.getByTestId('rectify-area-input').fill('海淀区中关村街道');
    await page.getByTestId('rectify-save-btn').click();
    await expect(page.getByTestId('pv-area')).toHaveText('海淀区中关村街道');

    // 3) Download JSON copy
    await page.getByTestId('privacy-tab-export').click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByTestId('export-json-btn').click();
    const dl = await downloadPromise;
    expect(dl.suggestedFilename()).toMatch(/^rider-personal-data-cand-.*\.json$/);
    await expect(page.getByTestId('export-json-preview')).toContainText('rider-recruitment-dsar-copy-v1');

    // Seed an extra sessionStorage marker to confirm complete wipe on withdraw
    await page.evaluate(() => sessionStorage.setItem('test_cache_marker', '1'));

    // 4) Withdraw consent & immediately delete -> wipes localStorage + sessionStorage + returns to Consent with receipt
    await page.getByTestId('withdraw-consent-btn').click();
    await expect(page.getByTestId('confirm-dialog')).toBeVisible();
    await page.getByTestId('confirm-dialog-confirm').click();

    await expect(page.getByTestId('consent-page')).toBeVisible();
    await expect(page.getByTestId('deletion-receipt-banner')).toContainText('rcpt-');

    const storageAfter = await page.evaluate(() => ({
      localLen: localStorage.length,
      sessionLen: sessionStorage.length,
    }));
    expect(storageAfter.localLen).toBe(0);
    expect(storageAfter.sessionLen).toBe(0);
    expect(consoleErrors).toEqual([]);
  });

  test('AC6: 10-second network disconnect & reconnect recovers session and progress without loss', async ({
    page,
    context,
  }) => {
    await page.goto('/?source_channel=poster_net_test');
    await page.getByTestId('consent-checkbox').check();
    await page.getByTestId('start-apply-btn').click();
    await expect(page.getByTestId('chat-page')).toBeVisible();

    // Complete 2/7 fields before disconnect
    await page.getByTestId('chat-input').fill('李测试');
    await page.getByTestId('chat-send-btn').click();
    await expect(page.getByTestId('progress-count')).toHaveText('1/7');

    await page.getByTestId('chat-input').fill('1996-04');
    await page.getByTestId('chat-send-btn').click();
    await expect(page.getByTestId('progress-count')).toHaveText('2/7');

    // Go offline for 10 full seconds!
    await context.setOffline(true);
    await expect(page.getByTestId('offline-banner')).toBeVisible();
    await expect(page.getByTestId('offline-banner')).toContainText('网络已断开');

    await page.waitForTimeout(10_000);

    // Restore network and verify automatic recovery preserves 2/7 progress & continues cleanly
    await context.setOffline(false);
    await expect(page.getByTestId('offline-banner')).toBeHidden({ timeout: 10_000 });
    await expect(page.getByTestId('progress-count')).toHaveText('2/7');

    await page.getByTestId('chat-input').fill('朝阳区望京街道');
    await page.getByTestId('chat-send-btn').click();
    await expect(page.getByTestId('progress-count')).toHaveText('3/7');
  });

  test('Minor (<18) polite stop (`end_minor`) and Voice unsupported graceful fallback', async ({ page }) => {
    // Ensure SpeechRecognition is absent in this browser context to test fallback
    await page.addInitScript(() => {
      delete (window as unknown as Record<string, unknown>).SpeechRecognition;
      delete (window as unknown as Record<string, unknown>).webkitSpeechRecognition;
    });

    await page.goto('/?source_channel=poster_minor_check');
    await page.getByTestId('consent-checkbox').check();
    await page.getByTestId('start-apply-btn').click();
    await expect(page.getByTestId('chat-page')).toBeVisible();

    // Voice button shows clear automatic fallback status when unsupported
    await page.getByTestId('voice-input-btn').click();
    await expect(page.getByTestId('voice-status')).toContainText('自动回退为文字');

    // Submit under-18 birth_ym -> polite stop card, no further prompting
    await page.getByTestId('chat-input').fill('2011-05');
    await page.getByTestId('chat-send-btn').click();
    await expect(page.getByTestId('minor-stop-card')).toBeVisible();
    await expect(page.getByTestId('chat-composer')).toHaveCount(0);
    await assertAIBannerVisible(page);
  });

  test('AC5: Zero overflow across 360 / 375 / 390 / 414px viewports AND 150% system font scale (24px root) with screenshots', async ({
    page,
  }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => consoleErrors.push(String(err)));

    const widths = [
      { w: 360, h: 800 },
      { w: 375, h: 812 },
      { w: 390, h: 844 },
      { w: 414, h: 896 },
    ];

    // Check Consent page across all 4 widths + 150% font scale
    for (const vp of widths) {
      await page.setViewportSize({ width: vp.w, height: vp.h });
      await page.goto('/?source_channel=poster_bj_01');
      await assertAIBannerVisible(page);
      await assertNoHorizontalOverflow(page, `consent-${vp.w}px-100%`);
      if (vp.w === 375 || vp.w === 414) {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `consent-${vp.w}px.png`), fullPage: true });
      }

      // Apply 150% system font scale (24px root font size)
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '24px';
      });
      await assertAIBannerVisible(page);
      await assertNoHorizontalOverflow(page, `consent-${vp.w}px-150%`);
      if (vp.w === 375) {
        await page.screenshot({ path: path.join(SCREENSHOT_DIR, `consent-375px-150scale.png`), fullPage: true });
      }
      await page.evaluate(() => {
        document.documentElement.style.fontSize = '';
      });
    }

    // Enter Chat & Privacy at 375px + 150% font scale to verify chat & privacy zero overflow
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/?source_channel=poster_bj_01');
    await page.getByTestId('consent-checkbox').check();
    await page.getByTestId('start-apply-btn').click();
    await expect(page.getByTestId('chat-page')).toBeVisible();
    await page.getByTestId('chat-input').fill('请问租车政策是什么？');
    await page.getByTestId('chat-send-btn').click();
    await expect(page.getByTestId('policy-card')).toBeVisible();

    await page.evaluate(() => {
      document.documentElement.style.fontSize = '24px';
    });
    await assertAIBannerVisible(page);
    await assertNoHorizontalOverflow(page, 'chat-375px-150%');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'chat-375px-150scale.png'), fullPage: false });

    await page.getByTestId('banner-privacy-btn').click();
    await expect(page.getByTestId('privacy-page')).toBeVisible();
    await assertAIBannerVisible(page);
    await assertNoHorizontalOverflow(page, 'privacy-375px-150%');
    await page.screenshot({ path: path.join(SCREENSHOT_DIR, 'privacy-375px-150scale.png'), fullPage: true });

    expect(consoleErrors).toEqual([]);
  });
});
