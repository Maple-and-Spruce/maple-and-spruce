import { getFunctionUrl, EMULATOR_CONFIG } from './emulator-config.js';

interface CallFunctionOptions<T> {
  functionName: string;
  data?: T;
  idToken?: string;
  /**
   * Extra request headers. Lets a suite exercise behavior that depends on the
   * raw HTTP request rather than the body — e.g. `x-forwarded-for` /
   * `user-agent`, which `FunctionContext` surfaces as ad-attribution signal.
   */
  headers?: Record<string, string>;
}

export interface FunctionResponse<R> {
  status: number;
  data?: R;
  error?: string;
  raw: unknown;
}

/**
 * `callFunction` for setup steps: returns the data, or throws saying which call
 * failed, with what status and error.
 *
 * `(await callFunction(...)).data!` in a `beforeAll` turns every failure into
 * "Cannot read properties of undefined", which hides whether the call was
 * refused, invalid or crashed (#47).
 */
export async function callFunctionOrThrow<
  RequestData = void,
  ResponseData = unknown,
>(options: CallFunctionOptions<RequestData>): Promise<ResponseData> {
  const result = await callFunction<RequestData, ResponseData>(options);
  if (result.status !== 200 || result.data === undefined) {
    throw new Error(
      `${options.functionName} failed with HTTP ${result.status}: ${JSON.stringify(result.raw)}`
    );
  }
  return result.data;
}

export async function callFunction<
  RequestData = void,
  ResponseData = unknown,
>(options: CallFunctionOptions<RequestData>): Promise<
  FunctionResponse<ResponseData>
> {
  const url = getFunctionUrl(options.functionName);

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Origin: EMULATOR_CONFIG.origin,
  };

  if (options.idToken) {
    headers['Authorization'] = `Bearer ${options.idToken}`;
  }

  Object.assign(headers, options.headers ?? {});

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ data: options.data ?? {} }),
    signal: AbortSignal.timeout(15000),
  });

  const bodyText = await response.text();
  let body: unknown;
  try {
    body = JSON.parse(bodyText);
  } catch {
    body = bodyText;
  }

  const result: FunctionResponse<ResponseData> = {
    status: response.status,
    raw: body,
  };

  if (typeof body === 'object' && body !== null && 'data' in body) {
    result.data = (body as { data: ResponseData }).data;
  }

  if (typeof body === 'object' && body !== null && 'error' in body) {
    result.error = (body as { error: string }).error;
  }

  return result;
}
