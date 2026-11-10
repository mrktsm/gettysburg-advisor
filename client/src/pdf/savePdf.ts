/** Saves a PDF the browser already holds at `url` (an object URL) as a download. */
export function savePdf(url: string, filename: string) {
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
}
