// The browser's own storage. Undefined while the page renders on the server.
export const authStorage = typeof window === 'undefined' ? undefined : window.localStorage;
