import {
  httpsCallable,
  httpsCallableFromURL,
  type HttpsCallableOptions,
} from 'firebase/functions';
import {
  getMapleFunctions,
  routerCallableUrl,
} from '@maple/ts/firebase/firebase-config';

/** Calls a route on a domain router (ADR-029) and returns its response body. */
export async function callRoute<Req, Res>(
  router: string,
  route: string,
  data: Req,
  options?: HttpsCallableOptions
): Promise<Res> {
  const callable = httpsCallableFromURL<Req, Res>(
    getMapleFunctions(),
    routerCallableUrl(router, route),
    options
  );
  return (await callable(data)).data;
}

/** The same for a function that is not on a router yet. */
export async function callFunction<Req, Res>(name: string, data: Req): Promise<Res> {
  return (await httpsCallable<Req, Res>(getMapleFunctions(), name)(data)).data;
}
