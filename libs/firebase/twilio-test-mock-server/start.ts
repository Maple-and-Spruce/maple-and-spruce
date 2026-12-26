/**
 * Starts the Twilio mock server for integration tests.
 *
 * Usage: npx tsx libs/firebase/twilio-test-mock-server/start.ts
 * Port 9991, or TWILIO_MOCK_SERVER_PORT.
 */
import { TwilioMockServer } from './src/lib/twilio-mock-server.js';

const port = parseInt(process.env['TWILIO_MOCK_SERVER_PORT'] ?? '9991', 10);
const mock = new TwilioMockServer();
const stop = (): void => void mock.stop().then(() => process.exit(0));
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

mock.start(port).then(
  () => console.log(`Twilio mock server running on http://localhost:${port}`),
  (err) => {
    console.error('Failed to start Twilio mock server:', err);
    process.exit(1);
  }
);
