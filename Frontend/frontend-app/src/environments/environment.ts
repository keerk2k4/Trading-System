// Development settings, used by `ng serve` and `ng test`. A production build
// swaps this file for environment.prod.ts (see fileReplacements in
// angular.json). Only public base URLs belong here: never API keys, signing
// secrets or market-data service addresses, since everything in this file
// ships to the browser.
//
// The base URLs come from .env (AUTH_API_BASE_URL, TRADE_API_BASE_URL) via
// env.generated.ts, which scripts/generate-env.mjs writes before every
// `npm start`, `npm run build` and `npm test`.
import { AUTH_API_BASE_URL, TRADE_API_BASE_URL } from './env.generated';

export const environment = {
  production: false,
  AUTH_API_BASE_URL,
  TRADE_API_BASE_URL
};
