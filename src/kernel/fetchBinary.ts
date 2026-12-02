// Scarica un file binario. Con VITE_TEXT_ASSETS=1 (host che servono solo testo) legge `<url>.b64.txt`,
// lo stesso file codificato in base64.
export async function fetchBinary(url: string): Promise<ArrayBuffer> {
  const textOnly = (import.meta.env?.VITE_TEXT_ASSETS as string | undefined) === '1';
  if (textOnly && !url.endsWith('.b64.txt')) url += '.b64.txt';
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  if (!url.endsWith('.b64.txt')) return res.arrayBuffer();
  const bin = Uint8Array.from(atob((await res.text()).trim()), (c) => c.charCodeAt(0));
  return bin.buffer;
}
