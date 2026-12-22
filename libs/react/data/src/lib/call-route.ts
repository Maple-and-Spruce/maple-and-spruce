import { httpsCallableFromURL } from 'firebase/functions';
import {
  getMapleFunctions,
  routerCallableUrl,
} from '@maple/ts/firebase/firebase-config';

/** Calls a route on a domain router (ADR-029) and returns its response body. */
export async function callRoute<Req, Res>(
  router: string,
  route: string,
  data: Req
): Promise<Res> {
  const callable = httpsCallableFromURL<Req, Res>(
    getMapleFunctions(),
    routerCallableUrl(router, route)
  );
  return (await callable(data)).data;
}
