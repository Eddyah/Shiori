// Adresse de la racine de l'app, vue depuis un worker.
// Les workers sont servis depuis assets/ (ou src/ en développement) : la racine est le dossier parent.
export const appBase = new URL('../', self.location.href).href
