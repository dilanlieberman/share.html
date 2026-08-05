import { test, expect } from '@playwright/test';

// Real user-agent strings captured from the Instagram app's in-app browser.
// The whole funnel hinges on recognising these, so they are the fixture.
const UA = {
  instagramIOS:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5_1 like Mac OS X) AppleWebKit/605.1.15 ' +
    '(KHTML, like Gecko) Mobile/15E148 Instagram 336.0.0.25.90 (iPhone14,3; iOS 17_5_1; ' +
    'en_US; en-US; scale=3.00; 1284x2778; 606033459)',
  instagramAndroid:
    'Mozilla/5.0 (Linux; Android 14; SM-S918B Build/UP1A.231005.007; wv) AppleWebKit/537.36 ' +
    '(KHTML, like Gecko) Version/4.0 Chrome/126.0.6478.71 Mobile Safari/537.36 ' +
    'Instagram 336.0.0.25.90 Android (34/14; 450dpi; 1080x2200; samsung; SM-S918B; dm3q; qcom; en_US)',
  safariIOS:
    'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5_1 like Mac OS X) AppleWebKit/605.1.15 ' +
    '(KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1',
  chromeAndroid:
    'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) ' +
    'Chrome/126.0.6478.71 Mobile Safari/537.36',
};

const phone = { width: 390, height: 844 };

function context(userAgent) {
  return { userAgent, viewport: phone, hasTouch: true, isMobile: true };
}

test.describe('in-app browsers get the escape hatch', () => {
  for (const [name, userAgent] of [
    ['Instagram iOS', UA.instagramIOS],
    ['Instagram Android', UA.instagramAndroid],
  ]) {
    test(`${name} never sees the OAuth button`, async ({ browser }) => {
      const ctx = await browser.newContext(context(userAgent));
      const page = await ctx.newPage();
      await page.goto('/funnel/join.html?ref=reel42');

      await expect(page.locator('body')).toHaveAttribute('data-mode', 'embedded');
      await expect(page.locator('#escape')).toBeVisible();
      await expect(page.locator('#direct')).toBeHidden();

      await ctx.close();
    });
  }

  test('iOS gets written instructions, since it has no intent:// escape', async ({ browser }) => {
    const ctx = await browser.newContext(context(UA.instagramIOS));
    const page = await ctx.newPage();
    await page.goto('/funnel/join.html');

    await expect(page.locator('#escape-steps')).toContainText('Open in external browser');
    await expect(page.locator('#escape-btn')).toBeHidden();

    await ctx.close();
  });

  test('Android gets a one-tap intent:// link that preserves attribution', async ({ browser }) => {
    const ctx = await browser.newContext(context(UA.instagramAndroid));
    const page = await ctx.newPage();
    await page.goto('/funnel/join.html?ref=reel42&src=bio');

    const href = await page.locator('#escape-btn').getAttribute('href');
    expect(href).toContain('intent://');
    expect(href).toContain('package=com.android.chrome');
    expect(href).toContain('ref=reel42');
    expect(href).toContain('src=bio');

    await ctx.close();
  });

  test('copy fallback works without the async clipboard API', async ({ browser }) => {
    const ctx = await browser.newContext(context(UA.instagramIOS));
    const page = await ctx.newPage();
    await page.addInitScript(() => {
      // Older in-app webviews expose no navigator.clipboard at all.
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
    });
    await page.goto('/funnel/join.html');

    await page.locator('#copy').click();
    await expect(page.locator('#copy-note')).toBeVisible();

    await ctx.close();
  });
});

test.describe('real browsers get the one-tap join', () => {
  for (const [name, userAgent] of [
    ['Safari iOS', UA.safariIOS],
    ['Chrome Android', UA.chromeAndroid],
  ]) {
    test(`${name} sees the Discord button`, async ({ browser }) => {
      const ctx = await browser.newContext(context(userAgent));
      const page = await ctx.newPage();
      await page.goto('/funnel/join.html');

      await expect(page.locator('body')).toHaveAttribute('data-mode', 'direct');
      await expect(page.locator('#direct')).toBeVisible();
      await expect(page.locator('#escape')).toBeHidden();

      await ctx.close();
    });
  }

  test('attribution is forwarded into the OAuth start URL', async ({ browser }) => {
    const ctx = await browser.newContext(context(UA.chromeAndroid));
    const page = await ctx.newPage();
    await page.goto('/funnel/join.html?ref=reel42&src=bio');

    const href = await page.locator('#continue').getAttribute('href');
    expect(href).toBe('/api/discord/start?ref=reel42&src=bio');

    await ctx.close();
  });

  test('junk attribution params are dropped, not forwarded', async ({ browser }) => {
    const ctx = await browser.newContext(context(UA.chromeAndroid));
    const page = await ctx.newPage();
    await page.goto('/funnel/join.html?ref=' + encodeURIComponent('">/evil') + '&src=ok');

    const href = await page.locator('#continue').getAttribute('href');
    expect(href).toBe('/api/discord/start?src=ok');

    await ctx.close();
  });
});

test('a returning user who cancelled sees a retry, not a dead end', async ({ browser }) => {
  const ctx = await browser.newContext(context(UA.chromeAndroid));
  const page = await ctx.newPage();
  await page.goto('/funnel/join.html?error=denied');

  await expect(page.locator('#error')).toBeVisible();
  await expect(page.locator('#error')).toContainText('cancelled');
  await expect(page.locator('#continue')).toBeVisible();

  await ctx.close();
});
