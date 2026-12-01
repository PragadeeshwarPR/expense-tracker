import { PDFDocument, StandardFonts } from 'pdf-lib';

/** Synthetic statements shaped like common Indian bank layouts. No real customer data. */
export const HDFC_CSV = `Account Statement for XXXXXX1234
Customer Name: TEST USER
Statement From : 01/11/2024 To : 30/11/2024

Date,Narration,Chq./Ref.No.,Value Dt,Withdrawal Amt.,Deposit Amt.,Closing Balance
01/11/24,UPI-SWIGGY-SWIGGY@YBL-YESB0YBLUPI-412345678901-ORDER 8821,0000412345678901,01/11/24,"1,250.00",,"98,750.00"
02/11/24,NEFT CR-HDFC0000001-ACME TECHNOLOGIES PVT LTD-SALARY NOV,N305241234567,02/11/24,,"85,000.00","1,83,750.00"
03/11/24,POS 4012XXXXXXXX1234 AMAZON PAY INDIA,0000000012345,03/11/24,"2,499.50",,"1,81,250.50"
05/11/24,UPI-UBER INDIA SYSTEMS-UBER@AXISBANK-UTIB0000001-412345678902-TRIP,0000412345678902,05/11/24,312.00,,"1,80,938.50"
05/11/24,UPI-UBER INDIA SYSTEMS-UBER@AXISBANK-UTIB0000001-412345678903-TRIP,0000412345678903,05/11/24,312.00,,"1,80,626.50"
07/11/24,ATM WDL 4012XXXXXXXX1234 BANGALORE,0000000099887,07/11/24,"5,000.00",,"1,75,626.50"
10/11/24,INT.PD 01-10-2024 TO 31-10-2024,,10/11/24,,112.75,"1,75,739.25"
`;

export const SBI_CSV = `Txn Date,Value Date,Description,Ref No./Cheque No.,Debit,Credit,Balance
"01 Nov 2024","01 Nov 2024","UPI/DR/412345678911/ZOMATO/YESB/zomato@ybl/Pay",UPI412345678911,"640.00","","24,360.00"
"03 Nov 2024","03 Nov 2024","TO TRANSFER-UPI/CR/412345678912/RAHUL KUMAR/SBIN/rahul@sbi/Dinner share",UPI412345678912,"","1,200.00","25,560.00"
"04 Nov 2024","04 Nov 2024","BY TRANSFER-NEFT*HDFC0000001*N12345*ACME CORP SALARY--",N12345,"","60,000.00","85,560.00"
`;

export const AXIS_AMOUNT_CSV = `Tran Date,CHQNO,PARTICULARS,Amount,DR/CR,BAL,SOL
15-10-2024,,UPI/P2M/412345678921/BIGBASKET/bb@icici,"1,800.00",DR,"20,200.00",123
16-10-2024,,SALARY CREDIT OCT,"40,000.00",CR,"60,200.00",123
`;

export const SIGNED_CSV = `Date,Description,Amount
2024-12-01,Netflix.com,-649.00
2024-12-02,Refund Myntra,1299.00
`;

/** Descriptions wrapped across two rows, as some exports do. */
export const WRAPPED_CSV = `Date,Narration,Debit,Credit,Balance
01/12/2024,UPI-MAKEMYTRIP INDIA,"8,400.00",,"10,000.00"
,PVT LTD-FLIGHT BOOKING,,,
02/12/2024,CASH DEPOSIT,,"2,000.00","12,000.00"
`;

export type PdfRow = { date: string; narration: string[]; debit?: string; credit?: string; balance: string };

/** Builds a text-layer PDF statement with a positioned table, like a bank would. */
export async function makeStatementPdf(rows: PdfRow[], opts: { extraPage?: boolean } = {}): Promise<Uint8Array> {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const size = 8;
  const col = { date: 30, narration: 90, debit: 330, credit: 400, balance: 480 };
  const right = (text: string, rightEdge: number) => rightEdge - font.widthOfTextAtSize(text, size);

  let page = doc.addPage([595, 842]);
  let y = 800;
  const drawHeader = () => {
    page.drawText('Statement of Account', { x: 30, y, size: 12, font });
    y -= 20;
    page.drawText('Date', { x: col.date, y, size, font });
    page.drawText('Narration', { x: col.narration, y, size, font });
    page.drawText('Withdrawals', { x: col.debit, y, size, font });
    page.drawText('Deposits', { x: col.credit, y, size, font });
    page.drawText('Balance', { x: col.balance, y, size, font });
    y -= 14;
  };
  drawHeader();

  rows.forEach((r, i) => {
    if (opts.extraPage && i === Math.ceil(rows.length / 2)) {
      page = doc.addPage([595, 842]);
      y = 800;
      drawHeader();
    }
    page.drawText(r.date, { x: col.date, y, size, font });
    page.drawText(r.narration[0]!, { x: col.narration, y, size, font });
    if (r.debit) page.drawText(r.debit, { x: right(r.debit, col.debit + 55), y, size, font });
    if (r.credit) page.drawText(r.credit, { x: right(r.credit, col.credit + 55), y, size, font });
    page.drawText(r.balance, { x: right(r.balance, col.balance + 60), y, size, font });
    y -= 12;
    for (const extra of r.narration.slice(1)) {
      page.drawText(extra, { x: col.narration, y, size, font });
      y -= 12;
    }
    y -= 4;
  });

  y -= 10;
  page.drawText('Closing Balance 1,23,456.00', { x: col.narration, y, size, font });
  return doc.save();
}

export const PDF_ROWS: PdfRow[] = [
  { date: '01/11/2024', narration: ['UPI-SWIGGY-SWIGGY@YBL-412345678901'], debit: '1,250.00', balance: '98,750.00' },
  { date: '02/11/2024', narration: ['NEFT CR-ACME TECHNOLOGIES-SALARY', 'NOV 2024'], credit: '85,000.00', balance: '1,83,750.00' },
  { date: '03/11/2024', narration: ['POS 4012XXXXXXXX1234 AMAZON PAY'], debit: '2,499.50', balance: '1,81,250.50' },
  { date: '05/11/2024', narration: ['UPI-UBER INDIA-UBER@AXISBANK-412345678902'], debit: '312.00', balance: '1,80,938.50' },
];
