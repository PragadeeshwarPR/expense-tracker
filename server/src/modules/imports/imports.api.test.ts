import { beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';

import { asUser, testApp } from '../../../test/helpers';
import { HDFC_CSV, makeStatementPdf, PDF_ROWS } from './fixtures';

const app = testApp();
const u = asUser(app, 'imp-user');
const other = asUser(app, 'imp-other');
let cat: Record<string, string> = {};

const upload = (user: ReturnType<typeof asUser>, content: string | Buffer, filename = 'statement.csv') =>
  user.post('/api/v1/imports').attach('file', Buffer.from(content), filename);

const allRows = async (user: ReturnType<typeof asUser>, id: string, filter = 'all') =>
  (await user.get(`/api/v1/imports/${id}/rows?limit=200&filter=${filter}`)).body.items as {
    id: string; description: string; type: string; amountMinor: number; categoryId: string; include: boolean; duplicate?: { kind: string }; issues: string[]; paymentMethod: string; categorisation: { method: string };
  }[];

beforeAll(async () => {
  const cats = (await u.get('/api/v1/categories')).body.items as { id: string; slug: string }[];
  cat = Object.fromEntries(cats.map((c) => [c.slug, c.id]));
});

describe('staging a CSV statement', () => {
  it('parses, matches merchants, categorises and previews without saving anything', async () => {
    const res = await upload(u, HDFC_CSV, 'hdfc-nov.csv');
    expect(res.status).toBe(201);
    expect(res.body.bankHint).toBe('HDFC-style');
    expect(res.body.import).toMatchObject({ adapter: 'csv', status: 'staged', fileName: 'hdfc-nov.csv', period: { from: '2024-11-01', to: '2024-11-10' }, stats: { total: 7, duplicates: 0, included: 7 }, previouslyImported: false });

    // Preview only — nothing in transactions yet.
    expect((await u.get('/api/v1/transactions')).body.total).toBe(0);

    const rows = await allRows(u, res.body.import.id);
    const by = (d: string) => rows.find((r) => r.description === d)!;
    expect(by('Swiggy')).toMatchObject({ type: 'expense', amountMinor: 125000, categoryId: cat['food-dining'], paymentMethod: 'upi', categorisation: { method: 'rule' } });
    expect(by('Amazon')).toMatchObject({ categoryId: cat['shopping'], paymentMethod: 'card' });
    expect(rows.filter((r) => r.description === 'Uber')).toHaveLength(2); // genuinely identical rows are both kept
    expect(rows.filter((r) => r.description === 'Uber').every((r) => r.include && r.categoryId === cat['transport'])).toBe(true);
    expect(rows.find((r) => r.description.startsWith('Acme'))).toMatchObject({ type: 'income', categoryId: cat['salary'] });
    expect(by('Bank interest')).toMatchObject({ type: 'income', categoryId: cat['interest-dividends'] });
    // ATM has no keyword rule → fallback category and a visible issue for the user to look at.
    expect(by('ATM withdrawal')).toMatchObject({ categoryId: cat['other-expense'], paymentMethod: 'cash' });
    expect(by('ATM withdrawal').issues).toContain('Could not categorise automatically');
  });

  it('lists import history', async () => {
    const list = (await u.get('/api/v1/imports')).body.items;
    expect(list.length).toBeGreaterThan(0);
    expect(list[0]).toMatchObject({ fileName: 'hdfc-nov.csv', status: 'staged' });
  });
});

describe('approval, commit, re-import and undo', () => {
  const user = asUser(app, 'imp-flow');

  it('lets the user adjust rows, then commits only what they approved', async () => {
    const staged = (await upload(user, HDFC_CSV)).body.import;
    const rows = await allRows(user, staged.id);
    const atm = rows.find((r) => r.description === 'ATM withdrawal')!;
    const cats = (await user.get('/api/v1/categories')).body.items as { id: string; slug: string }[];
    const food = cats.find((c) => c.slug === 'food-dining')!.id;
    const groceries = cats.find((c) => c.slug === 'groceries')!.id;

    // exclude ATM, recategorise Swiggy, rename Amazon
    expect((await user.patch(`/api/v1/imports/${staged.id}/rows/${atm.id}`).send({ include: false })).body.include).toBe(false);
    const sw = rows.find((r) => r.description === 'Swiggy')!;
    const patched = await user.patch(`/api/v1/imports/${staged.id}/rows/${sw.id}`).send({ categoryId: groceries, description: 'Swiggy Instamart' });
    expect(patched.body).toMatchObject({ categoryId: groceries, description: 'Swiggy Instamart', categorisation: { method: 'user' } });
    expect((await user.get(`/api/v1/imports/${staged.id}`)).body.stats.included).toBe(6);

    // category kind must match the row's type
    const salaryCat = cats.find((c) => c.slug === 'salary')!.id;
    expect((await user.patch(`/api/v1/imports/${staged.id}/rows/${sw.id}`).send({ categoryId: salaryCat })).status).toBe(422);
    void food;

    const committed = await user.post(`/api/v1/imports/${staged.id}/commit`).send({});
    expect(committed.status).toBe(200);
    expect(committed.body.import).toMatchObject({ status: 'committed', stats: { committed: 6 } });

    const txs = (await user.get('/api/v1/transactions?limit=50')).body;
    expect(txs.total).toBe(6);
    expect(txs.items.every((t: { source: { adapter: string; importId: string } }) => t.source.adapter === 'csv' && t.source.importId === staged.id)).toBe(true);
    expect(txs.items.find((t: { description: string }) => t.description === 'Swiggy Instamart')).toMatchObject({ categoryId: groceries, amountMinor: 125000, date: '2024-11-01' });
    expect(txs.items.some((t: { description: string }) => t.description === 'ATM withdrawal')).toBe(false);

    // completion notification
    expect((await user.get('/api/v1/notifications')).body.items.some((n: { type: string }) => n.type === 'import_complete')).toBe(true);

    // finished imports can't be edited or committed again
    expect((await user.post(`/api/v1/imports/${staged.id}/commit`).send({})).status).toBe(409);
    expect((await user.patch(`/api/v1/imports/${staged.id}/rows/${atm.id}`).send({ include: true })).status).toBe(409);
  });

  it('flags a re-uploaded statement as already imported and excludes every row', async () => {
    const again = await upload(user, HDFC_CSV);
    expect(again.body.import.previouslyImported).toBe(true);
    expect(again.body.import.stats).toMatchObject({ total: 7, duplicates: 6, included: 1 }); // the excluded ATM row wasn't saved, so it's new
    const dups = await allRows(user, again.body.import.id, 'duplicates');
    expect(dups).toHaveLength(6);
    expect(dups.every((d) => d.duplicate?.kind === 'exact' && !d.include && d.issues.includes('Already in your transactions'))).toBe(true);

    // The user may still override: include all and commit → server-side re-check prevents double insertion.
    await user.post(`/api/v1/imports/${again.body.import.id}/rows/bulk`).send({ include: true });
    const res = await user.post(`/api/v1/imports/${again.body.import.id}/commit`).send({});
    expect(res.body.skippedAsDuplicates).toBe(6);
    expect((await user.get('/api/v1/transactions')).body.total).toBe(7); // 6 + the ATM row, no duplicates
  });

  it('only one of several simultaneous commits succeeds', async () => {
    const fresh = asUser(app, 'imp-race');
    const staged = (await upload(fresh, HDFC_CSV)).body.import;
    const results = await Promise.all(Array.from({ length: 5 }, () => fresh.post(`/api/v1/imports/${staged.id}/commit`).send({})));
    expect(results.filter((r) => r.status === 200)).toHaveLength(1);
    expect(results.filter((r) => r.status === 409)).toHaveLength(4);
    expect((await fresh.get('/api/v1/transactions')).body.total).toBe(7);
  });

  it('flags a "possible duplicate" against a manually entered transaction', async () => {
    const m = asUser(app, 'imp-manual');
    const cats = (await m.get('/api/v1/categories')).body.items as { id: string; slug: string }[];
    await m.post('/api/v1/transactions').send({ type: 'expense', amountMinor: 125000, date: '2024-11-02', description: 'dinner at swiggy', categoryId: cats.find((c) => c.slug === 'food-dining')!.id });
    const staged = (await upload(m, HDFC_CSV)).body.import;
    const dup = (await allRows(m, staged.id, 'duplicates'))[0]!;
    expect(dup).toMatchObject({ description: 'Swiggy', include: false, duplicate: { kind: 'possible' } });
  });

  it('learns from the user’s own categorisation history', async () => {
    const l = asUser(app, 'imp-learn');
    const cats = (await l.get('/api/v1/categories')).body.items as { id: string; slug: string }[];
    const ent = cats.find((c) => c.slug === 'entertainment')!.id;
    // The user once filed "Acme Cafe" under Entertainment.
    await l.post('/api/v1/transactions').send({ type: 'expense', amountMinor: 100, date: '2024-01-01', description: 'Acme Cafe', merchantName: 'Acme Cafe', categoryId: ent });
    const csv = 'Date,Narration,Debit,Credit\n05/12/2024,POS 4012XXXXXXXX1234 ACME CAFE,"250.00",\n';
    const staged = (await upload(l, csv)).body.import;
    const [row] = await allRows(l, staged.id);
    expect(row).toMatchObject({ description: 'Acme Cafe', categoryId: ent, categorisation: { method: 'history' } });
  });

  it('undoes a committed import, removing exactly its transactions', async () => {
    const x = asUser(app, 'imp-undo');
    const cats = (await x.get('/api/v1/categories')).body.items as { id: string; slug: string }[];
    await x.post('/api/v1/transactions').send({ type: 'expense', amountMinor: 999, date: '2024-11-20', description: 'mine', categoryId: cats[0]!.id });
    const staged = (await upload(x, HDFC_CSV)).body.import;
    await x.post(`/api/v1/imports/${staged.id}/commit`).send({});
    expect((await x.get('/api/v1/transactions')).body.total).toBe(8);
    const undo = await x.delete(`/api/v1/imports/${staged.id}`);
    expect(undo.body.removedTransactions).toBe(7);
    expect((await x.get('/api/v1/transactions')).body.total).toBe(1);
    expect((await x.get(`/api/v1/imports/${staged.id}`)).status).toBe(404);
  });

  it('discards a staged import without touching transactions', async () => {
    const x = asUser(app, 'imp-discard');
    const staged = (await upload(x, HDFC_CSV)).body.import;
    expect((await x.delete(`/api/v1/imports/${staged.id}`)).body.removedTransactions).toBe(0);
    expect((await x.post(`/api/v1/imports/${staged.id}/commit`).send({})).status).toBe(404);
    expect((await x.get('/api/v1/transactions')).body.total).toBe(0);
  });
});

describe('PDF statements', () => {
  it('stages a text PDF statement end to end', async () => {
    const x = asUser(app, 'imp-pdf');
    const pdf = Buffer.from(await makeStatementPdf(PDF_ROWS));
    const res = await upload(x, pdf, 'nov.pdf');
    expect(res.status).toBe(201);
    expect(res.body.import).toMatchObject({ adapter: 'pdf', parserId: 'pdf:table', stats: { total: 4 } });
    const rows = await allRows(x, res.body.import.id);
    expect(rows.map((r) => [r.description, r.type])).toEqual([['Swiggy', 'expense'], ['Acme Technologies', 'income'], ['Amazon', 'expense'], ['Uber', 'expense']]);
    expect((await x.post(`/api/v1/imports/${res.body.import.id}/commit`).send({})).status).toBe(200);
    expect((await x.get('/api/v1/transactions')).body.items.every((t: { source: { adapter: string } }) => t.source.adapter === 'pdf')).toBe(true);
  });
});

describe('upload validation & security', () => {
  const x = asUser(app, 'imp-sec');

  it('requires authentication', async () => {
    const res = await request(app).post('/api/v1/imports').attach('file', Buffer.from(HDFC_CSV), 'a.csv');
    expect(res.status).toBe(401);
  });

  it('rejects missing, empty, binary and mismatched files', async () => {
    expect((await x.post('/api/v1/imports').send({})).status).toBe(400);
    expect((await upload(x, '', 'empty.csv')).body.error.code).toBe('EMPTY_FILE');
    expect((await upload(x, Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0]), 'sheet.csv')).body.error.code).toBe('BAD_FILE_TYPE'); // zip/xlsx disguised
    expect((await upload(x, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0]), 'pic.csv')).body.error.code).toBe('BAD_FILE_TYPE'); // NUL bytes
    expect((await upload(x, HDFC_CSV, 'statement.exe')).body.error.code).toBe('BAD_FILE_TYPE');
    expect((await upload(x, HDFC_CSV, 'statement.pdf')).status).toBe(422); // CSV content with a .pdf name → unreadable PDF
    const pdfNamedCsv = Buffer.from(await makeStatementPdf(PDF_ROWS));
    expect((await upload(x, pdfNamedCsv, 'sneaky.csv')).body.error.code).toBe('BAD_FILE_TYPE');
  });

  it('rejects files over 10 MB', async () => {
    const big = Buffer.alloc(10 * 1024 * 1024 + 10, 'a');
    const res = await upload(x, big, 'big.csv');
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe('FILE_TOO_LARGE');
  });

  it('explains unreadable statements instead of importing garbage', async () => {
    const res = await upload(x, 'name,age\nbob,5\n');
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('UNRECOGNISED_FORMAT');
    const noRows = await upload(x, 'Date,Narration,Debit,Credit\n');
    expect(noRows.body.error.code).toBe('NO_TRANSACTIONS_FOUND');
    expect((await x.get('/api/v1/imports')).body.items).toHaveLength(0);
  });

  it('handles Windows-1252 exports without mojibake', async () => {
    const csv = Buffer.from('Date,Narration,Debit,Credit\n05/12/2024,Caf\xe9 Coffee Day,"120.00",\n', 'latin1');
    const staged = (await upload(x, csv)).body.import;
    const [row] = await allRows(x, staged.id);
    expect(row!.description).toContain('Café');
  });

  it('flags future dates and excludes them', async () => {
    const future = 'Date,Narration,Debit,Credit\n01/01/2090,Time traveller,"10.00",\n05/12/2024,Today-ish,"10.00",\n';
    const staged = (await upload(x, future)).body.import;
    const rows = await allRows(x, staged.id);
    const f = rows.find((r) => r.description === 'Time Traveller' || r.description.toLowerCase().includes('time'))!;
    expect(f.include).toBe(false);
    expect(f.issues).toContain('Date is in the future');
  });

  it('never shows or lets another user act on someone else’s import', async () => {
    const staged = (await upload(x, HDFC_CSV)).body.import;
    const row = (await allRows(x, staged.id))[0]!;
    expect((await other.get(`/api/v1/imports/${staged.id}`)).status).toBe(404);
    expect((await other.get(`/api/v1/imports/${staged.id}/rows`)).status).toBe(404);
    expect((await other.patch(`/api/v1/imports/${staged.id}/rows/${row.id}`).send({ include: false })).status).toBe(404);
    expect((await other.post(`/api/v1/imports/${staged.id}/commit`).send({})).status).toBe(404);
    expect((await other.delete(`/api/v1/imports/${staged.id}`)).status).toBe(404);
    expect((await other.get('/api/v1/imports')).body.items.some((i: { id: string }) => i.id === staged.id)).toBe(false);
    // and the owner's import is untouched
    expect((await x.get(`/api/v1/imports/${staged.id}`)).body.status).toBe('staged');
  });

  it('limits rows per statement', async () => {
    const lines = ['Date,Narration,Debit,Credit'];
    for (let i = 0; i < 5001; i++) lines.push(`01/12/2024,Row ${i},"1.00",`);
    const res = await upload(x, lines.join('\n'));
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('TOO_MANY_ROWS');
  });
});
