/**
 * A typed contract for a domain router (ADR-041).
 *
 * One definition names a router's routes and says what each takes and returns.
 * The server and the browser are both checked against it, so a wrong route
 * name, request or answer does not compile.
 *
 * It holds no React and no Firebase, so any client can use it. It checks types
 * only: nothing here refuses a bad request at run time. That stays with the
 * Vest suites in the handlers.
 */
import { decodeDates, encodeDates } from './date-wire';

/** One route's types. They exist for the compiler; the value is empty. */
export interface RouteContract<TRequest, TResponse> {
  readonly types?: (request: TRequest) => TResponse;
}

export type RouteContracts = Record<string, RouteContract<never, object>>;

export type RequestOf<TRoute> =
  TRoute extends RouteContract<infer TRequest, object> ? TRequest : never;

export type ResponseOf<TRoute> =
  TRoute extends RouteContract<never, infer TResponse> ? TResponse : never;

export interface ApiContract<TRoutes extends RouteContracts> {
  /** The Cloud Function's name, and the first part of the URL. */
  readonly router: string;
  readonly routes: TRoutes;
  /**
   * How dates cross the wire. Carried here, rather than imported by the request
   * pipeline, so only functions with a contract bundle the code for it.
   */
  readonly wire: {
    readonly encode: (data: unknown) => unknown;
    readonly decode: (data: unknown) => unknown;
  };
}

export function route<TRequest, TResponse extends object>(): RouteContract<
  TRequest,
  TResponse
> {
  return {};
}

export function defineApi<TRoutes extends RouteContracts>(
  router: string,
  routes: TRoutes
): ApiContract<TRoutes> {
  return { router, routes, wire: { encode: encodeDates, decode: decodeDates } };
}
