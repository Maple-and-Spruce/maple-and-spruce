import { createClient, settingsApi } from '@maple/ts/firebase/api-contract';
import { callRoute } from './call-route';

/** The `settings` router, shared by the hooks that each manage one of its lists. */
export const settingsApiClient = createClient(settingsApi, callRoute);
