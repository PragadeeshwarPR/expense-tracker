import { importRowUpdateSchema, importRowsQuerySchema, objectIdSchema } from '@expense-tracker/shared';
import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';

import type { Env } from '../../config/env';
import { AppError } from '../../lib/errors';
import { createRateLimiter } from '../../middleware/rateLimit';
import { validate } from '../../middleware/validate';
import { stageStatement } from './pipeline';
import { commitImport, discardImport, getImport, listImports, listRows, setAllInclude, toImportDTO, updateRow, toRowDTO } from './service';

export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

const idParams = z.object({ id: objectIdSchema });
const rowParams = z.object({ id: objectIdSchema, rowId: objectIdSchema });

/** Decides the adapter from the file's CONTENT, not its name or the client-declared MIME type. */
export function sniffAdapter(fileName: string, buf: Buffer): 'pdf' | 'csv' {
  if (buf.length === 0) throw new AppError(422, 'EMPTY_FILE', 'The uploaded file is empty.');
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') {
    if (!/\.pdf$/i.test(fileName)) throw new AppError(422, 'BAD_FILE_TYPE', 'File name and content do not match.');
    return 'pdf';
  }
  if (!/\.(csv|txt)$/i.test(fileName)) throw new AppError(422, 'BAD_FILE_TYPE', 'Upload a CSV or PDF bank statement.');
  // Real text files never contain NUL bytes; binaries (xlsx, zip, images) do or start with a signature.
  if (buf.subarray(0, 8192).includes(0) || buf.subarray(0, 2).toString('latin1') === 'PK') {
    throw new AppError(422, 'BAD_FILE_TYPE', 'This does not look like a CSV text file. Export the statement as CSV (not Excel).');
  }
  return 'csv';
}

export function importsRouter({ env }: { env: Env }): Router {
  const r = Router();
  const upload = multer({
    storage: multer.memoryStorage(), // never written to disk
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 4, parts: 6 },
  });
  // Parsing is CPU-heavy: limit per user (not per IP) once authenticated.
  const uploadLimiter = createRateLimiter({
    windowMs: 60 * 60 * 1000,
    limit: env.NODE_ENV === 'test' ? 1000 : 30,
    keyGenerator: (req) => `import:${String(req.user.id)}`,
    validate: { keyGeneratorIpFallback: false },
  });

  r.get('/', async (req, res) => {
    res.json({ items: await listImports(req.user.id) });
  });

  r.post('/', uploadLimiter, upload.single('file'), async (req, res) => {
    const file = req.file;
    if (!file) throw AppError.badRequest('Attach a statement file in the "file" field');
    const body = z.object({ pdfPassword: z.string().max(100).optional() }).safeParse(req.body ?? {});
    if (!body.success) throw AppError.badRequest('Invalid form fields');
    const adapter = sniffAdapter(file.originalname, file.buffer);
    const { imp, parsed } = await stageStatement({
      userId: req.user.id,
      adapter,
      fileName: file.originalname.replace(/[^\w.\- ()]/g, '_'),
      buffer: file.buffer,
      pdfPassword: body.data.pdfPassword,
    });
    res.status(201).json({ import: toImportDTO(imp), bankHint: parsed.bankHint ?? null, skipped: parsed.skipped.slice(0, 20) });
  });

  r.get('/:id', validate({ params: idParams }), async (req, res) => {
    res.json(toImportDTO(await getImport(req.user.id, req.valid.params.id)));
  });

  r.get('/:id/rows', validate({ params: idParams, query: importRowsQuerySchema }), async (req, res) => {
    res.json(await listRows(req.user.id, req.valid.params.id, req.valid.query));
  });

  r.post(
    '/:id/rows/bulk',
    validate({ params: idParams, body: z.object({ include: z.boolean(), onlyDuplicates: z.boolean().default(false) }) }),
    async (req, res) => {
      await setAllInclude(req.user.id, req.valid.params.id, req.valid.body.include, req.valid.body.onlyDuplicates);
      res.json(toImportDTO(await getImport(req.user.id, req.valid.params.id)));
    },
  );

  r.patch('/:id/rows/:rowId', validate({ params: rowParams, body: importRowUpdateSchema }), async (req, res) => {
    const row = await updateRow(req.user.id, req.valid.params.id, req.valid.params.rowId, req.valid.body);
    res.json(toRowDTO(row));
  });

  r.post('/:id/commit', validate({ params: idParams }), async (req, res) => {
    const { imp, skippedAsDuplicates } = await commitImport(req.user.id, req.valid.params.id);
    res.json({ import: toImportDTO(imp), skippedAsDuplicates });
  });

  r.delete('/:id', validate({ params: idParams }), async (req, res) => {
    res.json(await discardImport(req.user.id, req.valid.params.id));
  });

  return r;
}
