import { describe, expect, it } from '@jest/globals'
import { linesOf, pointOf, readAmount, readBankFile, readDay, type Sheet } from '../bankFile'

const read = (text: string, usual?: 'dmy' | 'mdy') => {
  const file = readBankFile(text, usual)
  if (!file) return null
  return file.kind === 'statement' ? file.lines : linesOf(file, file.mapping).lines
}
const short = (text: string, usual?: 'dmy' | 'mdy') => read(text, usual)?.map(({ day, amount, description }) => [day, amount, description])

describe('bank files', () => {
  it('reads an American file with one amount column', () => {
    const text = 'Date,Description,Amount,Running Bal.\n03/14/2026,"GARDEN BISTRO, INC",66.00,1066.00\n03/02/2026,Monthly fee,-2.50,1000.00\n'
    expect(short(text)).toEqual([['2026-03-14', '66.00', 'GARDEN BISTRO, INC'], ['2026-03-02', '-2.50', 'Monthly fee']])
  })

  it('reads a file with columns for money in and money out', () => {
    const text = 'Date;Details;Paid out;Paid in;Balance\n05/01/2026;Rent;1,200.00;;800.00\n17/01/2026;Refund;;35.10;835.10'
    expect(short(text, 'mdy')).toEqual([['2026-01-05', '-1200.00', 'Rent'], ['2026-01-17', '35.10', 'Refund']])
  })

  it('reads a German file with details above the table and amounts like 1.234,56', () => {
    const text = '"Konto";"DE00 1234"\n"Zeitraum";"März 2026"\n\n"Buchungstag";"Wertstellung";"Begünstigter";"Verwendungszweck";"Betrag (EUR)";"Saldo"\n"02.03.2026";"03.03.2026";"Müller GmbH";"RE 1001";"1.234,56";"2.000,00"\n"05.03.2026";"05.03.2026";"Stadtwerke";"Strom";"-89,00";"1.911,00"'
    expect(short(text)).toEqual([['2026-03-02', '1234.56', 'Müller GmbH RE 1001'], ['2026-03-05', '-89.00', 'Stadtwerke Strom']])
  })

  it('reads Spanish, Polish and Korean column names', () => {
    expect(short('Fecha;Concepto;Importe\n01/04/2026;Alquiler;-900,00', 'dmy')).toEqual([['2026-04-01', '-900.00', 'Alquiler']])
    expect(short('Data operacji;Opis operacji;Kwota\n2026-04-01;Czynsz;-1 900,00 PLN')).toEqual([['2026-04-01', '-1900.00', 'Czynsz']])
    expect(short('거래일시,적요,출금액,입금액,잔액\n2026.04.01 10:22:01,임대료,"900,000",0,"100,000"\n2026.04.02 09:00:00,김민수,0,"50,000","150,000"')).toEqual([['2026-04-01', '-900000', '임대료'], ['2026-04-02', '50000', '김민수']])
  })

  it('reads OFX with and without closing tags', () => {
    const old = 'OFXHEADER:100\n<OFX><BANKTRANLIST>\n<STMTTRN>\n<TRNTYPE>CREDIT\n<DTPOSTED>20260314120000[-5:EST]\n<TRNAMT>66.00\n<FITID>A1\n<NAME>Garden &amp; Co\n</STMTTRN>\n<STMTTRN><DTPOSTED>20260315</DTPOSTED><TRNAMT>-2.5</TRNAMT><FITID>A2</FITID><MEMO>Fee</MEMO></STMTTRN>'
    expect(read(old)).toEqual([{ day: '2026-03-14', amount: '66.00', description: 'Garden & Co', reference: 'A1' }, { day: '2026-03-15', amount: '-2.5', description: 'Fee', reference: 'A2' }])
  })

  it('reads a file without column names', () => {
    expect(short('2026-01-05,Coffee,-3.20\n2026-01-06,Sale,10')).toEqual([['2026-01-05', '-3.20', 'Coffee'], ['2026-01-06', '10', 'Sale']])
  })

  it('keeps the reference of a line the same, also when a longer file repeats another one', () => {
    const january = 'Date,Description,Reference,Amount\n2026-01-05,Coffee,INV-1,-3.20\n2026-01-06,Sale,INV-2,10'
    const references = (text: string) => read(text)?.map((line) => line.reference)
    expect(references(january)).toEqual(['INV-1', 'INV-2'])
    expect(references(`${january}\n2026-02-01,Sale,INV-2,10`)).toEqual(['INV-1', 'INV-2', 'INV-2'])
  })

  it('says how many rows it left out, and can turn the signs around', () => {
    const file = readBankFile('Date,Description,Amount\n01/20/2026,Paper,12.00\n01/21/2026,Nothing,0.00 \n01/22/2026,Refund,-3.00') as Sheet
    const found = linesOf(file, { ...file.mapping, flip: true })
    expect(found.lines.map((line) => line.amount)).toEqual(['-12.00', '3.00'])
    expect(file.rows.length - found.lines.length).toBe(found.skipped)
  })

  it('finds nothing in a file that is something else', () => {
    expect(readBankFile('Hello\nthis is a letter, not a bank file')).toBeNull()
  })
})

describe('amounts and days', () => {
  it.each([['1,234.56', '.', '1234.56'], ['1.234,56', ',', '1234.56'], ['(12.00)', '.', '-12.00'], ['12.00-', '.', '-12.00'], ['-$1,234.50', '.', '-1234.50'], ['−5,00 €', ',', '-5.00'], ['+7', '.', '7'], ['0.00', '.', null], ['abc', '.', null]] as const)('%s', (text, point, wanted) => {
    expect(readAmount(text, point)).toBe(wanted)
  })

  it('knows which sign is the decimal point', () => {
    expect(pointOf(['1,000', '12.50'])).toBe('.')
    expect(pointOf(['1.000', '12,50'])).toBe(',')
    expect(pointOf(['1,000'])).toBe('.')
    expect(pointOf(['1.000.000'])).toBe(',')
  })

  it('refuses days that do not exist', () => {
    expect(readDay('31/02/2026', 'dmy')).toBeNull()
    expect(readDay('13/01/2026', 'mdy')).toBeNull()
    expect(readDay('20260131', 'mdy')).toBe('2026-01-31')
  })
})
