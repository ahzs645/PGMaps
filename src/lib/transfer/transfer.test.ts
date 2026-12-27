import { expect, it } from 'vitest'
import { isPrivateHost, offerAddress, offerLink, readOffer, SENDABLE, sendProblem } from './index'

const offer = { host: '192.168.1.20', port: 51234, token: 'ab'.repeat(16), code: '0123456789ABCDEFGHJKMNPQRS' }

it('carries the address and code to the phone and back', () => {
  const link = offerLink(offer)
  expect(link).toMatch(/^pgmaps-field:\/\/receive\?/)
  expect(readOffer(link)).toEqual(offer)
  expect(readOffer(offerLink(offer, 'pgmaps-field-dev'))).toEqual(offer)
  expect(offerAddress(offer)).toBe('http://192.168.1.20:51234/' + offer.token)
  // The code opens the file, so it is never part of what is asked over the network.
  expect(offerAddress(offer)).not.toContain(offer.code)
})

it('only ever points the phone at its own network', () => {
  const link = offerLink(offer)
  for (const host of ['8.8.8.8', '172.32.0.1', '127.0.0.1', '192.168.1.999', '10.0.0', 'example.org', '0.0.0.0'])
    expect(readOffer(link.replace(offer.host, host)), host).toBeUndefined()
  for (const host of ['10.0.0.4', '172.20.10.2', '192.168.0.255']) expect(isPrivateHost(host)).toBe(true)
  for (const bad of [
    link + '&x=1',
    link.replace('51234', '80'),
    link.replace('51234', '99999'),
    link.replace(offer.token, 'short'),
    link.replace(offer.code, 'WRONG'),
    link.replace('pgmaps-field', 'https'),
    link.replace('192.168.1.20', 'user@192.168.1.20'),
  ])
    expect(readOffer(bad), bad).toBeUndefined()
})

it('names what a phone can open', () => {
  expect(['BC.pgmaps.zip', 'ride.FIT', 'list.pgmaps.json'].every((name) => SENDABLE.test(name))).toBe(true)
  expect(['notes.pdf', 'run.sh', 'x.zip.exe'].some((name) => SENDABLE.test(name))).toBe(false)
})

it('refuses what the phone could not open before drawing a code', () => {
  const mb = 1024 * 1024
  expect(sendProblem('map.zip', 150 * mb)).toBeUndefined()
  expect(sendProblem('map.zip', 201 * mb)).toMatch('200 MB')
  expect(sendProblem('ride.gpx', 9 * mb)).toMatch('8 MB')
  expect(sendProblem('ride.gpx', 0)).toMatch('empty')
  expect(sendProblem('notes.pdf', 10)).toMatch('GPX')
})
