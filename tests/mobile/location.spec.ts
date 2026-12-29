import { test, expect, testUser } from './fixtures';
import { locationName } from '../e2e/testHelpers';
import { alert, button, dialog, field, heading, type Phone } from './phone';

const PREFIX = 'test_phone_loc_';
const user = testUser('test_phone_user_', PREFIX);

const CREATE = button(/Create location$/);

/** Log in as the spec's account and wait for Explore. */
async function login(phone: Phone) {
  await test.step('Log in', async () => {
    await phone.fill(field('email'), user.account.email);
    await phone.fill(field('password'), user.account.password);
    await phone.tap(button('Log in'));
    await phone.expectPage('#explore');
  });
}

/** Fill the open location form with valid values and return them. */
async function fillLocation(phone: Phone) {
  const fields = {
    name: locationName(PREFIX),
    latitude: '56.8',
    longitude: '-3.2',
    approach: 'Follow the path from the gate.',
  };
  for (const [name, value] of Object.entries(fields)) await phone.fill(field(name), value);
  return fields;
}

/** The saved location with this name, read through the API rather than the app. */
async function savedLocation(name: string) {
  const response = await user.request.get('/api/guide', { timeout: 10_000 });
  expect(response.status(), 'Reading the guide succeeded').toBe(200);
  return (await response.json()).locations.find((item: { name: string }) => item.name === name);
}

test('creates a location', async ({ phone }) => {
  await login(phone);
  const fields = await test.step('Create the location', async () => {
    await phone.tap(CREATE);
    const values = await fillLocation(phone);
    await phone.tap(button('Save location'));
    await phone.expectHidden(dialog());
    return values;
  });
  await test.step('Check it is shown and saved', async () => {
    await phone.expectPage(/^#location=/);
    await phone.expectVisible(heading(fields.name));
    expect(await savedLocation(fields.name), 'Saved with the submitted values').toMatchObject(fields);
  });
});

test('Back closes a dialog, then returns to the previous page', async ({ phone }) => {
  await login(phone);
  const fields = await test.step('Create a location to open', async () => {
    await phone.tap(CREATE);
    const values = await fillLocation(phone);
    await phone.tap(button('Save location'));
    await phone.expectVisible(heading(values.name));
    return values;
  });
  await test.step('Back closes an open dialog and stays on the page', async () => {
    await phone.tap(button(/Add boulder$/));
    await phone.expectVisible(dialog());
    // The form focuses its first field, which brings up the keyboard.
    await phone.hideKeyboard();
    await phone.expectVisible(dialog());
    await phone.back();
    await phone.expectHidden(dialog());
    await phone.expectVisible(heading(fields.name));
  });
  await test.step('Back returns to Explore', async () => {
    await phone.back();
    await phone.expectPage('#explore');
  });
});

test('keeps what was typed when the connection drops, and saves once it returns', async ({ phone }) => {
  await login(phone);
  const fields = await test.step('Save with no connection', async () => {
    await phone.tap(CREATE);
    const values = await fillLocation(phone);
    await phone.loseConnection();
    await phone.tap(button('Save location'));
    await phone.expectVisible(alert("Couldn't reach SideProj. Check your connection and try again."));
    return values;
  });
  await test.step('Save again after reconnecting', async () => {
    await phone.reconnect();
    await phone.tap(button('Save location'));
    await phone.expectHidden(dialog());
    await phone.expectVisible(heading(fields.name));
    expect(await savedLocation(fields.name), 'Saved with what was first typed').toMatchObject(fields);
  });
});
