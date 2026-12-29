/*
 * Specs import `test` and `expect` from here.
 *
 * phone     The app, freshly opened with no saved data, on a device whose screen is being recorded.
 * testUser  Give a spec file its own account, and an API client signed in as it to check what was saved.
 */
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { test as base, expect, type APIRequestContext, type Page } from '@playwright/test';
import { remote } from 'webdriverio';
import { deleteAccountsWithPrefix, deleteLocationsWithPrefix } from '../e2e/apiTestHelpers';
import { createApiAccount, type TestAccount } from '../e2e/seedHelpers';
import { APP_ID, buildApp, connectServers, deviceLog, deviceTime, prepareDevice, startAppium } from './android';
import type { Device } from './android';
import { Phone } from './phone';

type Setup = { device: Device; app: string; appium: Awaited<ReturnType<typeof startAppium>> };

export const test = base.extend<{ phone: Phone }, { setup: Setup }>({
  // One device, app build and Appium server for all of a worker's tests. The first build downloads Gradle and its
  // libraries, so it has its own long limit.
  setup: [
    async ({}, use) => {
      // Both take a while, so they run side by side. If one fails, let the other finish before reporting it.
      const [ready, built] = await Promise.allSettled([prepareDevice(), buildApp()]);
      if (ready.status === 'rejected') throw ready.reason;
      if (built.status === 'rejected') throw built.reason;
      const device = ready.value,
        app = built.value;
      const appium = await startAppium();
      connectServers(device, 'tests');
      try {
        await use({ device, app, appium });
      } finally {
        appium.stop();
        // Leave the app usable with `npm run dev`.
        connectServers(device, 'dev');
      }
    },
    { scope: 'worker', timeout: 15 * 60_000 },
  ],

  phone: [
    async ({ setup }, use, info) => {
      const { device, app, appium } = setup;
      connectServers(device, 'tests');
      const since = deviceTime(device);
      const driver = await remote({
        hostname: '127.0.0.1',
        port: appium.port,
        logLevel: 'error',
        connectionRetryTimeout: 170_000,
        connectionRetryCount: 0,
        capabilities: {
          platformName: 'Android',
          'wdio:enforceWebDriverClassic': true,
          'appium:automationName': 'UiAutomator2',
          'appium:udid': device.id,
          'appium:app': app,
          'appium:appPackage': APP_ID,
          'appium:appActivity': '.MainActivity',
          // Clears the app's data, so every test starts signed out.
          'appium:noReset': false,
          'appium:disableWindowAnimation': true,
          // Restarting the app ends its web view, so connect to the new one afresh.
          'appium:recreateChromeDriverSessions': true,
          'appium:newCommandTimeout': 300,
          'appium:adbExecTimeout': 60_000,
          'appium:uiautomator2ServerInstallTimeout': 60_000,
        },
      } as Parameters<typeof remote>[0]);
      const phone = new Phone(driver, device);
      try {
        // The reporter measures the action list's times from the end of this step.
        await test.step('Start screen recording', () => driver.startRecordingScreen({ timeLimit: 900 }));
        let opened = false;
        try {
          await phone.openWebView();
          opened = true;
          await use(phone);
        } finally {
          await collect(phone, since, appium.log, !opened || info.status !== info.expectedStatus);
        }
      } finally {
        await driver.deleteSession().catch(() => {});
      }
    },
    { timeout: 240_000 },
  ],
});

/** Attach the recording and, after a failure, the screen, page outline and logs. One failing doesn't stop the rest. */
async function collect(phone: Phone, since: string, appiumLog: () => string, failed: boolean) {
  const info = test.info();
  // Attached as files, which is what the dashboard copies into its run history.
  const attach = async (name: string, get: () => Promise<Buffer | string> | string) => {
    try {
      const image = name.endsWith('.png');
      const file = info.outputPath(name);
      await writeFile(file, await get());
      await info.attach(path.parse(name).name, { contentType: image ? 'image/png' : 'text/plain', path: file });
    } catch (error) {
      console.warn(`Could not attach ${name}: ${error instanceof Error ? error.message : error}`);
    }
  };
  const base64 = async (value: Promise<string>) => Buffer.from(await value, 'base64');
  if (failed) {
    await attach('screenshot.png', () => base64(phone.driver.takeScreenshot()));
    await attach('phone-snapshot.txt', () => phone.snapshot());
    await attach('device-log.txt', () => deviceLog(phone.device, since));
  }
  try {
    const file = info.outputPath('video.mp4');
    await phone.driver.saveRecordingScreen(file);
    await info.attach('video', { contentType: 'video/mp4', path: file });
  } catch (error) {
    console.warn(`Could not save the recording: ${error instanceof Error ? error.message : error}`);
  }
  if (failed) await attach('appium-log.txt', () => appiumLog().slice(-60_000));
}

/**
 * Give the spec file its own account. Call at the top level of a spec. Afterwards the account's locations (matching
 * the location prefix) are removed, then the account.
 * @param accountPrefix - Stable prefix for the account's email and display name, such as `test_phone_login_`.
 * @param locationPrefix - Stable prefix the spec uses for location names.
 * @returns A holder with the account and an API client signed in as it, once beforeAll has run.
 */
export function testUser(accountPrefix: string, locationPrefix: string) {
  const user = {} as { account: TestAccount; request: APIRequestContext };
  test.beforeAll(async ({ playwright }) => {
    user.account = await createApiAccount(accountPrefix);
    user.request = await playwright.request.newContext({ baseURL: test.info().project.use.baseURL });
    const { email, password } = user.account;
    const response = await user.request.post('/api/login', { data: { email, password }, timeout: 10_000 });
    expect(response.status(), 'API login succeeded').toBe(200);
  });
  test.afterAll(async ({}, info) => {
    // The cleanup helper only uses the page's API client.
    if (user.request) await deleteLocationsWithPrefix({ request: user.request } as Page, locationPrefix, info);
    await deleteAccountsWithPrefix(accountPrefix, info);
    await user.request?.dispose();
  });
  return user;
}

export { expect };
