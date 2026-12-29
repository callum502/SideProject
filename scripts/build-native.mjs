// Builds the front end for the phone app into dist-native/, apart from the website's dist/, which `npm run dev` keeps
// rebuilding. The app calls the server at SERVER_URL: by default the local one, which `npm run android:connect` makes
// reachable from a phone or emulator.
import { build } from 'vite';

const server = new URL(process.env.SERVER_URL || 'http://127.0.0.1:5173');
if (server.protocol !== 'https:' && server.hostname !== '127.0.0.1')
  throw new Error('SERVER_URL must be an HTTPS address, or http://127.0.0.1 with a port for a local server.');
process.env.VITE_SERVER_URL = server.origin;
await build({ resolve: { preserveSymlinks: true }, build: { outDir: 'dist-native' } });
console.log(`The app will use the server at ${server.origin}`);
