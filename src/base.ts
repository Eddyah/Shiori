// URL of the app root, as seen from a worker.
// Workers are served from assets/ (or src/ in development): the root is the parent folder.
export const appBase = new URL('../', self.location.href).href
