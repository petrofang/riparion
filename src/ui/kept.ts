/** First part of every name things are kept under in the browser. A preview has its own, so it can never touch the real saves. */
export const KEPT: string = import.meta.env?.VITE_KEPT || 'canopy';
