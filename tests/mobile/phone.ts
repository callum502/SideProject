/*
 * What a test can do on the phone. Every action waits for its target, and appears in the dashboard's action list with
 * its time in the video.
 *
 * Targets, found the way a person or screen reader would:
 *   button, link, heading   By visible or accessible name (exact text, or a pattern).
 *   field                   A form field by its name attribute.
 *   alert                   An error message containing the text.
 *   dialog                  The open dialog.
 *
 * phone.tap / fill          Use a target.
 * phone.expectVisible       Wait until a target is on screen.
 * phone.expectHidden        Wait until a target is gone.
 * phone.expectPage          Wait until the app is on a page, such as #explore.
 * phone.back                Press Android's Back button.
 * phone.hideKeyboard        Put the on-screen keyboard away with Back, if it's showing.
 * phone.restart             Force-stop the app and open it again, keeping its data.
 * phone.loseConnection      Cut the app off from the server; phone.reconnect undoes it.
 */
import { fileURLToPath } from 'node:url';
import { test } from '@playwright/test';
import type { Browser } from 'webdriverio';
import { APP_ID, connectServers, type Device } from './android';

const TIMEOUT = 20_000;
const slowMo = Number(process.env.PW_SLOW_MO) || 0;
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

type Name = string | RegExp;
export type Target = { label: string; css: string; name?: Name };
const named = (kind: string, css: string) => (name: Name) => ({ label: `${kind} ${quote(name)}`, css, name }) as Target;
const quote = (name: Name) => (typeof name === 'string' ? `"${name}"` : String(name));

export const button = named('button', 'button, [role=button]');
export const link = named('link', 'a[href]');
export const heading = named('heading', 'h1, h2, h3, h4');
export const alert = (text: string): Target => ({
  label: `error message "${text}"`,
  css: '[role=alert]',
  name: new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
});
export const field = (name: string): Target => ({
  label: `field "${name}"`,
  css: `input[name="${name}"], textarea[name="${name}"], select[name="${name}"]`,
});
export const dialog = (): Target => ({ label: 'dialog', css: 'dialog[open]' });

/** Runs in the app's page: the first visible match, only inside the open dialog if there is one. */
function findInPage(css: string, name: string | null, pattern: string | null, flags: string, outline: boolean) {
  const open = [...document.querySelectorAll('dialog[open]')].at(-1);
  const nameOf = (element: Element) => {
    const label = element.getAttribute('aria-label');
    if (label) return label;
    const copy = element.cloneNode(true) as Element;
    for (const hidden of copy.querySelectorAll('[aria-hidden=true]')) hidden.remove();
    return copy.textContent || '';
  };
  const visible = (element: Element) =>
    element.getClientRects().length > 0 && getComputedStyle(element).visibility !== 'hidden';
  const candidates = [...(open || document).querySelectorAll(css)];
  if (open?.matches(css)) candidates.unshift(open);
  const found = candidates.find(element => {
    if (!visible(element)) return false;
    const text = nameOf(element).replace(/\s+/g, ' ').trim();
    return pattern !== null ? new RegExp(pattern, flags).test(text) : name === null || text === name;
  }) as HTMLElement | undefined;
  // Marks what is about to be tapped or typed into, so the video shows it.
  if (found && outline) {
    const before = found.style.outline;
    found.scrollIntoView({ block: 'center' });
    found.style.outline = '3px solid rgb(239, 68, 68)';
    setTimeout(() => (found.style.outline = before), 700);
  }
  return found || null;
}

/** The line of the spec file that called the current action. */
function specLocation() {
  const line = new Error().stack?.split('\n').find(l => /\.spec\.ts:\d+:\d+/.test(l));
  const match = line?.match(/(file:\/\/\S+|(?:[A-Za-z]:)?[^():]+\.spec\.ts):(\d+):(\d+)/);
  if (!match) return undefined;
  const file = match[1].startsWith('file:') ? fileURLToPath(match[1]) : match[1].replace(/^\s*at\s+(async\s+)?/, '');
  return { file, line: Number(match[2]), column: Number(match[3]) };
}

export class Phone {
  constructor(
    readonly driver: Browser,
    readonly device: Device
  ) {}

  /** Run one action as a reported step. A failure points at the spec's line, not at this file. */
  private act<T>(title: string, action: () => Promise<T>): Promise<T> {
    const location = specLocation();
    return test.step(
      title,
      async () => {
        if (slowMo) await wait(slowMo);
        try {
          return await action();
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          const failure = new Error(message);
          if (location)
            failure.stack = `Error: ${message}\n    at ${location.file}:${location.line}:${location.column}`;
          throw failure;
        }
      },
      { location }
    );
  }

  private async find(target: Target, outline = false) {
    const { css, name } = target;
    const pattern = name instanceof RegExp ? name : null;
    const found = await this.driver.execute(
      findInPage,
      css,
      typeof name === 'string' ? name : null,
      pattern && pattern.source,
      pattern ? pattern.flags : '',
      outline
    );
    return found && (await this.driver.$(found as any));
  }

  /** Try until it works or time runs out. The page can be redrawn between finding an element and using it. */
  private async until<T>(problem: string, attempt: () => Promise<T | null | false | undefined>) {
    const deadline = Date.now() + TIMEOUT;
    let last = '';
    for (;;) {
      try {
        const result = await attempt();
        if (result) return result;
        last = '';
      } catch (error) {
        last = error instanceof Error ? error.message.split('\n')[0] : String(error);
      }
      if (Date.now() > deadline)
        throw new Error(`${problem} within ${TIMEOUT / 1000} s.${last ? `\nLast error: ${last}` : ''}`);
      await wait(200);
    }
  }

  tap(target: Target) {
    return this.act(`Tap ${target.label}`, async () => {
      await this.until(`Could not tap ${target.label}`, async () => {
        const element = await this.find(target, true);
        if (!element || !(await element.isEnabled())) return false;
        await element.click();
        return true;
      });
    });
  }

  fill(target: Target, value: string) {
    // The value isn't in the title, as it can be a password.
    return this.act(`Fill ${target.label}`, async () => {
      await this.until(`Could not fill ${target.label}`, async () => {
        const element = await this.find(target, true);
        if (!element || !(await element.isEnabled())) return false;
        await element.setValue(value);
        return (await element.getValue()) === value;
      });
    });
  }

  expectVisible(target: Target) {
    return this.act(`Expect ${target.label} to be visible`, async () => {
      await this.until(`Expected ${target.label} to be visible, but it did not appear`, () => this.find(target));
    });
  }

  expectHidden(target: Target) {
    return this.act(`Expect ${target.label} to be hidden`, async () => {
      await this.until(`Expected ${target.label} to go away, but it did not`, async () => !(await this.find(target)));
    });
  }

  expectPage(hash: Name) {
    return this.act(`Expect page ${quote(hash)}`, async () => {
      let current = '';
      const matches = async () => {
        current = await this.driver.execute(() => window.location.hash);
        return typeof hash === 'string' ? current === hash : hash.test(current);
      };
      await this.until(`Expected page ${quote(hash)}, but it did not open`, matches).catch(error => {
        throw new Error(`${error.message}\nThe app is on: ${current || '(no page)'}`);
      });
    });
  }

  back() {
    return this.act('Press Back', async () => {
      await this.driver.execute('mobile: pressKey', { keycode: 4 });
    });
  }

  /** While the keyboard is up, Android uses Back to hide it, so the app doesn't see that press. */
  hideKeyboard() {
    return this.act('Hide the keyboard', async () => {
      const shown = () => this.driver.execute('mobile: isKeyboardShown') as Promise<boolean>;
      // It slides up shortly after a field is focused.
      await wait(1000);
      if (!(await shown())) return;
      await this.driver.execute('mobile: pressKey', { keycode: 4 });
      await this.until('The keyboard did not hide', async () => !(await shown()));
    });
  }

  restart() {
    return this.act('Restart the app', async () => {
      // Leave the web view first, as it goes away with the app.
      await this.driver.switchContext('NATIVE_APP');
      await this.driver.execute('mobile: terminateApp', { appId: APP_ID });
      await this.driver.execute('mobile: activateApp', { appId: APP_ID });
      await this.openWebView();
    });
  }

  loseConnection() {
    return this.act('Lose the connection to the server', async () => connectServers(this.device, 'nothing'));
  }

  reconnect() {
    return this.act('Reconnect to the server', async () => connectServers(this.device, 'tests'));
  }

  /** Wait for the app's page to load, and direct commands at it. */
  async openWebView() {
    const name = 'WEBVIEW_' + APP_ID;
    const deadline = Date.now() + 60_000;
    let last = '';
    while (Date.now() < deadline) {
      try {
        const contexts = (await this.driver.getContexts()) as string[];
        if (contexts.includes(name)) {
          await this.driver.switchContext(name);
          if (await this.driver.execute(() => !!document.querySelector('#root > *'))) return;
        }
      } catch (error) {
        last = error instanceof Error ? error.message : String(error);
      }
      await wait(500);
    }
    throw new Error('The app opened but its page did not load within 60 s.' + (last ? '\nLast error: ' + last : ''));
  }

  /** The page as a short text outline, for the AI analysis. */
  snapshot(): Promise<string> {
    return this.driver.execute(() => {
      const lines = ['Page: ' + location.hash];
      const css =
        'h1,h2,h3,h4,button,a[href],input,select,textarea,p,li,dialog[open],[role=alert],[role=status],img[alt]';
      for (const e of document.querySelectorAll<HTMLElement>(css)) {
        if (!e.getClientRects().length || lines.length > 300) continue;
        const kind = e.getAttribute('role') || e.tagName.toLowerCase();
        const label = e.getAttribute('aria-label') || e.getAttribute('alt') || '';
        const text = label || (e.matches('dialog') ? '' : (e.textContent || '').replace(/\s+/g, ' ').trim());
        const secret = e.getAttribute('type') === 'password';
        const input = e.matches('input,select,textarea') ? (e as HTMLInputElement) : null;
        const value = input ? ` name="${input.name}" value="${secret ? '(hidden)' : input.value}"` : '';
        const state = (e as HTMLButtonElement).disabled ? ' [disabled]' : '';
        const inDialog = !e.matches('dialog') && e.closest('dialog[open]') ? '  ' : '';
        lines.push(`${inDialog}- ${kind} "${text.slice(0, 160)}"${value}${state}`);
      }
      return lines.join('\n');
    });
  }
}
