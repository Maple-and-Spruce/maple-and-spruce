import { createServer, type AddressInfo } from 'node:net';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DocumentReference, Firestore } from 'firebase-admin/firestore';
import { createTransport } from 'nodemailer';
import { deliverMail, type MailTransport } from './deliver-mail';

type Doc = Record<string, unknown>;

/** Just enough Firestore: one store, dotted updates, transactions one at a time. */
function fakeDb(docs: Record<string, Doc>) {
  const snapshot = (path: string) => ({
    exists: path in docs,
    data: () => (docs[path] ? structuredClone(docs[path]) : undefined),
    get: (field: string) => docs[path]?.[field],
  });
  const update = (path: string, changes: Doc) => {
    if (!docs[path]) throw new Error(`No document to update: ${path}`);
    for (const [key, value] of Object.entries(changes)) {
      const keys = key.split('.');
      const last = keys.pop() as string;
      let target = docs[path];
      for (const k of keys) {
        target[k] ??= {};
        target = target[k] as Doc;
      }
      target[last] = value;
    }
  };
  const doc = (path: string) => ({
    path,
    get: async () => snapshot(path),
    update: async (changes: Doc) => update(path, changes),
  });
  let queue: Promise<unknown> = Promise.resolve();
  const db = {
    collection: (name: string) => ({ doc: (id: string) => doc(`${name}/${id}`) }),
    runTransaction: (run: (t: unknown) => Promise<unknown>) => {
      const result = queue.then(() =>
        run({
          get: async (ref: { path: string }) => snapshot(ref.path),
          update: (ref: { path: string }, changes: Doc) => update(ref.path, changes),
        })
      );
      queue = result.catch(() => undefined);
      return result;
    },
  };
  return db as unknown as Firestore;
}

const WELCOME = {
  subject: 'Hi {{name}}',
  html: '<p>Hi {{name}}</p>{{#if note}}<i>{{note}}</i>{{/if}}<a href="{{{url}}}">Go</a>',
  text: 'Hi {{name}}',
};

let docs: Record<string, Doc>;
let db: Firestore;
let transport: { verify: ReturnType<typeof vi.fn>; sendMail: ReturnType<typeof vi.fn> };

const ref = () => db.collection('mail').doc('m1') as DocumentReference;
const deliver = () => deliverMail(db, ref(), transport as MailTransport);
const delivery = () => docs['mail/m1']['delivery'] as Doc;
const queue = (mail: Doc) => {
  docs = { 'mail/m1': mail, 'email-templates/welcome': WELCOME };
  db = fakeDb(docs);
};

beforeEach(() => {
  queue({ to: 'robin@example.com', message: { subject: 'Hello', text: 'Body' } });
  transport = {
    verify: vi.fn().mockResolvedValue(true),
    sendMail: vi.fn().mockResolvedValue({
      messageId: '<1@example.com>',
      accepted: ['robin@example.com'],
      rejected: [],
      response: '250 OK',
    }),
  };
});

describe('deliverMail', () => {
  it('sends a written message and records the outcome', async () => {
    await expect(deliver()).resolves.toBe('sent');
    expect(transport.sendMail).toHaveBeenCalledWith({
      to: ['robin@example.com'],
      subject: 'Hello',
      text: 'Body',
    });
    expect(delivery()).toMatchObject({
      state: 'SUCCESS',
      error: null,
      leaseExpireTime: null,
      info: { messageId: '<1@example.com>', response: '250 OK' },
    });
  });

  it('fills in a template, escaping values in the HTML only', async () => {
    queue({
      to: ['robin@example.com', 'sam@example.com'],
      replyTo: 'music@example.com',
      template: {
        name: 'welcome',
        data: { name: "O'Hara & Co", url: 'https://example.com/?a=1&b=2' },
      },
    });
    await deliver();
    expect(transport.sendMail).toHaveBeenCalledWith({
      to: ['robin@example.com', 'sam@example.com'],
      replyTo: 'music@example.com',
      subject: "Hi O'Hara & Co",
      html: '<p>Hi O&#x27;Hara &amp; Co</p><a href="https://example.com/?a=1&b=2">Go</a>',
      text: "Hi O'Hara & Co",
    });
  });

  it.each([
    ['a missing template', { to: 'a@example.com', template: { name: 'nope' } }, 'No email template named "nope"'],
    ['no recipient', { message: { text: 'x' } }, 'The mail has no recipient'],
  ])('records an error for %s and sends nothing', async (_what, mail, error) => {
    queue(mail);
    await expect(deliver()).resolves.toBe('failed');
    expect(transport.sendMail).not.toHaveBeenCalled();
    expect(delivery()['state']).toBe('ERROR');
    expect(delivery()['error']).toContain(error);
  });

  it('does not send again after a failure that may have gone through', async () => {
    transport.sendMail.mockRejectedValue(new Error('socket closed'));
    await expect(deliver()).resolves.toBe('failed');
    await expect(deliver()).resolves.toBe('skipped');
    expect(transport.sendMail).toHaveBeenCalledTimes(1);
  });

  it('leaves the mail unclaimed when sign-in fails, so a later try sends it', async () => {
    transport.verify.mockRejectedValueOnce(new Error('Invalid login'));
    await expect(deliver()).rejects.toThrow('Invalid login');
    expect(docs['mail/m1']).not.toHaveProperty('delivery');
    await expect(deliver()).resolves.toBe('sent');
  });

  it.each(['PROCESSING', 'SUCCESS', 'ERROR'])('leaves a mail that is %s alone', async (state) => {
    docs['mail/m1']['delivery'] = { state };
    await expect(deliver()).resolves.toBe('skipped');
    expect(transport.sendMail).not.toHaveBeenCalled();
  });

  it('does nothing when the document is already gone', async () => {
    delete docs['mail/m1'];
    await expect(deliver()).resolves.toBe('skipped');
  });

  it('sends once when Firebase runs it twice at the same moment', async () => {
    const results = await Promise.all([deliver(), deliver()]);
    expect(results.sort()).toEqual(['sent', 'skipped']);
    expect(transport.sendMail).toHaveBeenCalledTimes(1);
  });

  // The extension's steps, from its 0.2.7 source: one transaction per event,
  // new -> PENDING, then PENDING -> PROCESSING, and only that winner sends.
  it.each([0, 1, 2, 3, 4, 5, 6])(
    'sends once beside the extension (%i ticks apart)',
    async (ticks) => {
      const extensionSend = vi.fn();
      const extensionEvent = () =>
        db.runTransaction(async (t) => {
          const state = ((await t.get(ref())).data()?.['delivery'] as Doc)?.['state'];
          if (!state) t.update(ref(), { delivery: { state: 'PENDING' } });
          if (state === 'PENDING') t.update(ref(), { 'delivery.state': 'PROCESSING' });
          return state;
        });
      const extension = async () => {
        for (let i = 0; i < ticks; i++) await Promise.resolve();
        if (!(await extensionEvent())) {
          if ((await extensionEvent()) === 'PENDING') extensionSend();
        }
      };
      await Promise.all([deliver(), extension()]);
      expect(transport.sendMail.mock.calls.length + extensionSend.mock.calls.length).toBe(1);
    }
  );

  it('speaks real SMTP: signs in, then sends the rendered message', async () => {
    const lines: string[] = [];
    const server = createServer((socket) => {
      let inBody = false;
      socket.write('220 test ESMTP\r\n');
      socket.on('data', (chunk) => {
        for (const line of chunk.toString().split('\r\n').filter(Boolean)) {
          lines.push(line);
          if (inBody) {
            if (line === '.') { inBody = false; socket.write('250 queued\r\n'); }
          } else if (line.startsWith('EHLO')) socket.write('250-test\r\n250 AUTH PLAIN\r\n');
          else if (line.startsWith('AUTH')) socket.write('235 ok\r\n');
          else if (line === 'DATA') { inBody = true; socket.write('354 go\r\n'); }
          else if (line === 'QUIT') socket.end('221 bye\r\n');
          else socket.write('250 ok\r\n');
        }
      });
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    queue({ to: 'robin@example.com', template: { name: 'welcome', data: { name: 'Robin' } } });

    const smtp = createTransport(
      {
        host: '127.0.0.1',
        port: (server.address() as AddressInfo).port,
        ignoreTLS: true,
        auth: { user: 'shop', pass: 'test-only' },
      },
      { from: 'Maple & Spruce <shop@example.com>' }
    );
    await expect(deliverMail(db, ref(), smtp)).resolves.toBe('sent');
    server.close();

    expect(lines).toContain('RCPT TO:<robin@example.com>');
    expect(lines).toContain('Subject: Hi Robin');
    expect(lines).toContain('From: "Maple & Spruce" <shop@example.com>');
    expect(lines.filter((l) => l.startsWith('MAIL FROM'))).toHaveLength(1);
    expect(delivery()).toMatchObject({ state: 'SUCCESS', info: { accepted: ['robin@example.com'] } });
  });
});
