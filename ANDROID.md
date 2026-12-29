# Android app

The Android app is the same React front end as the website, wrapped with [Capacitor](https://capacitorjs.com). The front end is copied into the app, and it calls the same server as the website. `src/native.js` holds what differs from the website: the server's address, the login token and the Back button.

## One-time setup

1. Install Node 24 or later (`node -v` shows yours).
2. Install [Android Studio](https://developer.android.com/studio) (2026.1.4 or later). On first launch choose the **Standard** setup and let it download everything.
3. In the project folder, run `npm install`.
4. Run `npm run android:build`, then `npm run android:open` to open the project in Android Studio.
5. Wait for **Gradle sync** to finish at the bottom of the window. The first sync downloads a lot. If it asks to install a missing SDK version, accept.
6. Open **Device Manager** on the right-hand side, choose **+** then **Create Virtual Device**, pick a phone such as a Pixel, and pick a recent system image. Download the image if asked, then finish.

## Run it

1. Start Docker, local Supabase (`npx supabase start`) and the server (`npm run dev`). Leave the server running.
2. In Android Studio's **Device Manager**, press ▶ next to the virtual phone and wait for its home screen.
3. In a second terminal, run `npm run android:connect`. On the phone, `127.0.0.1` normally means the phone itself; this points it at your computer. Run it again whenever the phone restarts.
4. In Android Studio, choose the phone in the toolbar and press the green ▶ **Run** button.

After changing anything in `src/`, run `npm run android:build` and press ▶ again. Server changes only need `npm run dev` restarting.

## If something goes wrong

- **"Couldn't reach SideProj"**: check `npm run dev` is running, then run `npm run android:connect` again.
- **Photos don't load or upload**: check local Supabase is running, then run `npm run android:connect` again.
- **See the app's console**: with the app open, visit `chrome://inspect` in Chrome on your computer and choose **inspect** under SideProj.

## Using another server

`SERVER_URL=https://sideproj.rocks npm run android:build` builds the app against the live site. That server must already be running a version that accepts the app.

## Not included yet

- Google sign-in: Google blocks it inside an app's web view, so the app offers email login only.
- Logins last 24 hours, as on the website.
- The app icon and splash screen are Capacitor's defaults, and there is no signed release build.
