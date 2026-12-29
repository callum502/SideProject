import { App } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { SecureStorage } from '@aparajita/capacitor-secure-storage';
import { canGoBack } from './navigation.mjs';

// What differs in the phone app, which runs this same front end from files on the phone instead of from the server.
export const isNative = Capacitor.isNativePlatform();

// The phone app is built with the server's address (see scripts/build-native.mjs); the website uses its own.
const server = isNative ? import.meta.env.VITE_SERVER_URL : '';
// The full address of a path on the server, such as /api/session or a photo's /media/ URL.
export const serverUrl = path => server + path;

// The website's session is a cookie. The phone app isn't on the server's own site, so it can't use that cookie: it
// sends the session token itself, and keeps it encrypted on the phone.
const TOKEN_KEY = 'sessionToken';
let token;
export async function sessionToken() {
  if (token === undefined) token = SecureStorage.get(TOKEN_KEY).catch(() => null);
  return token;
}
export async function setSessionToken(value) {
  token = value;
  if (value) await SecureStorage.set(TOKEN_KEY, value);
  else await SecureStorage.remove(TOKEN_KEY);
}

// Android's Back closes an open dialog, then goes back a page, and leaves the app from the first page or Explore.
if (isNative)
  App.addListener('backButton', () => {
    const dialog = [...document.querySelectorAll('dialog[open]')].at(-1);
    if (dialog) dialog.querySelector('button[aria-label="Close"]')?.click();
    else if (canGoBack() && window.location.hash !== '#explore') window.history.back();
    else App.minimizeApp();
  });
