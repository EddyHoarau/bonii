/** Réduit une photo dans le navigateur (grand côté de `cote` points au plus, JPEG) : envoi léger et rapide. */
export async function reduire(fichier: Blob, cote = 1568): Promise<Blob> {
  const image = await createImageBitmap(fichier);
  const k = Math.min(1, cote / Math.max(image.width, image.height));
  const toile = document.createElement("canvas");
  toile.width = Math.round(image.width * k);
  toile.height = Math.round(image.height * k);
  toile.getContext("2d")!.drawImage(image, 0, 0, toile.width, toile.height);
  return new Promise((ok, ko) => toile.toBlob((b) => (b ? ok(b) : ko(new Error("réduction impossible"))), "image/jpeg", 0.85));
}
