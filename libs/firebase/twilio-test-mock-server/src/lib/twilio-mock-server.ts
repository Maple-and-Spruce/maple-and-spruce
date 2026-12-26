/**
 * Stand-in for Twilio's "send a message" endpoint. Shapes follow
 * https://www.twilio.com/docs/messaging/api/message-resource; they were not
 * captured from a live account.
 *
 * `GET /__sent` lists accepted texts and `DELETE /__sent` clears them, so a
 * spec in another process can see what was sent.
 */
import http from 'http';

/** Behaves like someone who replied STOP. */
export const STOPPED_NUMBER = '+13045550110';
/** Behaves like Twilio being down. */
export const FAILING_NUMBER = '+13045550150';

const MESSAGES_PATH = /^\/2010-04-01\/Accounts\/[^/]+\/Messages\.json$/;

export class TwilioMockServer {
  private server: http.Server | null = null;
  private sent: Record<string, string>[] = [];

  start(port: number): Promise<void> {
    return new Promise((resolve, reject) => {
      this.server = http.createServer((req, res) => {
        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          const [status, body] = this.answer(
            req,
            Buffer.concat(chunks).toString()
          );
          res.writeHead(status, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify(body));
        });
      });
      this.server.on('error', reject);
      this.server.listen(port, () => resolve());
    });
  }

  stop(): Promise<void> {
    return new Promise((resolve) => {
      if (this.server) this.server.close(() => resolve());
      else resolve();
    });
  }

  private answer(req: http.IncomingMessage, raw: string): [number, unknown] {
    if (req.url === '/__sent') {
      if (req.method === 'DELETE') this.sent = [];
      return [200, this.sent];
    }
    if (req.method !== 'POST' || !MESSAGES_PATH.test(req.url ?? '')) {
      return [404, { code: 20404, status: 404 }];
    }
    if (!req.headers.authorization?.startsWith('Basic ')) {
      return [401, { code: 20003, message: 'Authenticate', status: 401 }];
    }
    const form = Object.fromEntries(new URLSearchParams(raw));
    if (!form['To'] || !form['Body'] || !form['MessagingServiceSid']) {
      return [400, { code: 21604, message: 'Missing field', status: 400 }];
    }
    if (form['To'] === STOPPED_NUMBER) {
      return [
        400,
        {
          code: 21610,
          message: 'Attempt to send to unsubscribed recipient',
          status: 400,
        },
      ];
    }
    if (form['To'] === FAILING_NUMBER) {
      return [503, { code: 20503, message: 'Unavailable', status: 503 }];
    }
    this.sent.push(form);
    return [201, { sid: `SM${this.sent.length}`, status: 'accepted' }];
  }
}
