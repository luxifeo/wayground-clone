// PDF -> one PNG per page, rendered in the browser, so a PDF worksheet goes through the same image pipeline as photos
// (the server keeps the layout, tables and pictures that text extraction would lose). pdf.js is loaded on first use.

const TARGET_WIDTH = 1800; // px of the longest side; the server sends 1600 px to the model

export const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');

/** Renders pages 1..maxPages of a PDF file; returns { files: File[], total: number of pages in the PDF }. */
export async function pdfToImages(file, maxPages) {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const base = (file.name || 'document').replace(/\.pdf$/i, '').replace(/[^\w.-]+/g, '_').slice(0, 60) || 'document'; // ASCII: safe in multipart
  const files = [];
  try {
    for (let i = 1; i <= Math.min(doc.numPages, maxPages); i++) {
      const page = await doc.getPage(i);
      const v1 = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: Math.min(4, TARGET_WIDTH / Math.max(v1.width, v1.height)) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(viewport.width);
      canvas.height = Math.ceil(viewport.height);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff'; // transparent PDF backgrounds would turn black in JPEG later
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport }).promise;
      const blob = await new Promise((res, rej) => canvas.toBlob((b) => (b ? res(b) : rej(new Error('render failed'))), 'image/png'));
      files.push(new File([blob], `${base}-p${i}.png`, { type: 'image/png' }));
      page.cleanup();
    }
    return { files, total: doc.numPages };
  } finally {
    doc.destroy();
  }
}
