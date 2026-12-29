import { test, testUser } from './fixtures';
import { alert, button, field, heading, link } from './phone';

const user = testUser('test_phone_login_', 'test_phone_login_loc_');

test('logs in, stays signed in after the app restarts, and logs out', async ({ phone }) => {
  await test.step('Log in', async () => {
    await phone.expectVisible(heading('Welcome back'));
    await phone.fill(field('email'), user.account.email);
    await phone.fill(field('password'), user.account.password);
    await phone.tap(button('Log in'));
    await phone.expectPage('#explore');
    await phone.expectVisible(button(/^Account menu for /));
  });
  await test.step('Restart the app', async () => {
    await phone.restart();
    await phone.expectVisible(button(/^Account menu for /));
  });
  await test.step('Log out', async () => {
    await phone.tap(button(/^Account menu for /));
    await phone.expectVisible(link('Profile'));
    await phone.tap(button('Log Out'));
    await phone.expectVisible(heading('Welcome back'));
  });
  await test.step('Stay logged out after another restart', async () => {
    await phone.restart();
    await phone.expectVisible(heading('Welcome back'));
    await phone.expectHidden(button(/^Account menu for /));
  });
});

test('refuses a wrong password', async ({ phone }) => {
  await test.step('Log in with the wrong password', async () => {
    await phone.fill(field('email'), user.account.email);
    await phone.fill(field('password'), 'not-the-password');
    await phone.tap(button('Log in'));
  });
  await test.step('See an error and stay signed out', async () => {
    await phone.expectVisible(alert('Incorrect email or password.'));
    await phone.expectHidden(button(/^Account menu for /));
  });
});
