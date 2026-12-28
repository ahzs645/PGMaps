import { describe, expect, it } from 'vitest'
import { readAuction } from './auction'

const report = `Timber Sale Status for TA0012
Auction Date. Thursday, October 1, 2026
Sec/Cat:..... 4
Location:.... Sample Creek
Volume:...... 1,234 /m3
Upset Rate:.. $8.02 /m3
Auction results have been approved
Status:..... AWARDED
Client Number: 00000000
Client Name: EXAMPLE LTD.
Bonus Bid:.. $0.00/m3
Bid Deposit Received: $12.00`

describe('copied provincial reports', () => {
  it('extracts published award fields and excludes identifiers and deposits', () => {
    expect(readAuction(report, 'TA0012')).toEqual({
      date: '2026-10-01',
      status: 'AWARDED',
      volume: 1234,
      upset: 8.02,
      bonus: 0,
      winner: 'EXAMPLE LTD.',
    })
  })

  it('never assigns a winner or bonus based on a pending or unapproved result', () => {
    expect(readAuction(report.replace('AWARDED', 'PENDING'), 'TA0012')).toMatchObject({ winner: null, bonus: null })
    expect(readAuction(report.replace('been approved', 'not been approved'), 'TA0012')).toMatchObject({
      winner: null,
      bonus: null,
    })
  })

  it('rejects a different licence, multiple records, and incomplete reports', () => {
    expect(() => readAuction(report, 'TA0013')).toThrow(/TA0013/)
    expect(() => readAuction(report + '\n' + report, 'TA0012')).toThrow(/single/)
    expect(() => readAuction(report + '\nStatus: OTHER', 'TA0012')).toThrow(/single-status/)
    expect(() => readAuction(report.replace('Auction Date', ''), 'TA0012')).toThrow(/date/)
    expect(() => readAuction('No auction records found', 'TA0012')).toThrow(/heading/)
  })
})
