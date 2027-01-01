/// <reference types="vite/client" />

import type { OosApi } from '../shared/ipc-types';

declare global {
  interface Window {
    readonly oos: OosApi;
  }
}

export {};
