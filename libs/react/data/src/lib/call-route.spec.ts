import { deleteApp, initializeApp } from 'firebase/app';
import { getFunctions } from 'firebase/functions';
import { afterEach, expect, it, vi } from 'vitest';
import { createClient, defineApi, route } from '@maple/ts/firebase/api-contract';

const app = initializeApp({ projectId: 'test', apiKey: 'test', appId: 'test' }, 'wire');
vi.mock('@maple/ts/firebase/firebase-config', () => ({
  getMapleFunctions: () => getFunctions(app),
  routerCallableUrl: (router: string, name: string) => `https://fn.test/${router}/${name}`,
}));

import { callRoute } from './call-route';

const api = createClient(
  defineApi('things', { save: route<object, { ok: boolean }>() }),
  callRoute
);

afterEach(async () => {
  vi.unstubAllGlobals();
  await deleteApp(app);
});

/** Firebase's real client, stopped just before the network. */
it('sends a request exactly as Firebase would without the contract', async () => {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(String(init.body)).data);
    return Response.json({ result: { ok: true } });
  });
  const form = {
    id: 'a',
    phone: undefined,
    notes: '',
    cleared: null,
    sessions: [{ dateTime: new Date('2030-01-02T12:00:00Z'), room: undefined }],
  };

  await callRoute('things', 'save', form);
  await api.save(form);

  const [plain, { __meta, ...typed }] = sent;
  expect(typed).toEqual(plain);
  expect(typed).toMatchObject({ phone: null, sessions: [{ room: null }] });
  expect(__meta).toBeDefined();
});
