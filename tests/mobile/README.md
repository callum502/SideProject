# Android app tests

These tests drive the real Android app on an emulator or phone. [Appium](https://appium.io) taps, types and records the screen, and Playwright's test runner runs the tests, so they appear in the same test dashboard as the browser tests. They cover what only the phone can break; the browser tests in `tests/e2e/` cover the screens and server rules both share.

## One-time setup

1. Set up the Android app and an emulator by following [ANDROID.md](../../ANDROID.md).
2. In the project folder, run `npm install`, then `npm run test:android:install`. Appium is installed here, in `tests/mobile/`, so the website doesn't carry it. It needs Node 24.15 or later.
3. The tests also need local Supabase and the keys in `.env.local`, as the browser tests do.

## Run them

Start Docker and local Supabase (`npx supabase start`), then either:

- **In the dashboard:** run `npm run test:dashboard`, open http://127.0.0.1:5190, choose **Android**, tick the tests and press **Run selected**.
- **In the terminal:** run `npm run test:android`. To choose tests, add Playwright's options: `npm run test:android -- --grep "Back"`.

You don't need to start the server, connect the phone or build the app first. The tests:

- use the running emulator or connected phone, or start your first emulator if there is none (set `ANDROID_SERIAL` to choose a device);
- build the app when its source has changed, which can take a few minutes the first time;
- start their own server on port 5174 and point the app at it.

**The app's data is cleared before each test**, so you'll be signed out of SideProj on that device. Afterwards the app is pointed back at `npm run dev`.

The first run also downloads the ChromeDriver that matches the device's web view, so it needs the internet.

## Write a test

Import `test`, `expect` and `testUser` from `./fixtures`, and targets such as `button` and `field` from `./phone`. `phone.ts` lists every action. Put actions inside `test.step()`, so the dashboard shows which part failed. Actions wait up to 20 seconds for their target, so fixed pauses aren't needed.

- `phone.restart()` closes and reopens the app, keeping its data.
- `phone.loseConnection()` and `phone.reconnect()` cut the app off from the server and restore it.

## When a test fails

The dashboard keeps the screen recording, a screenshot, the phone's log (`device-log`) and Appium's log (`appium-log`). There is no Playwright trace, as that only covers browsers. **AI analysis** reads all of these and works as it does for the browser tests. **Retry headed** isn't offered, because the emulator is already visible.

- **"No Android device is running…"**: make an emulator in Android Studio's Device Manager.
- **"Appium did not start"**: run `npm run test:android:install` again, and check `node -v`.
- **The app opens but its page doesn't load**: restart the emulator, then retry.
- **"INSTALL_FAILED_UPDATE_INCOMPATIBLE"**: the app on the device came from another computer. Uninstall SideProj from the device, then retry.

iOS tests will use the same tests and actions, once there is an iOS app.
