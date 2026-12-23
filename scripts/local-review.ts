import type { IncomingMessage } from 'node:http'

/** Whether a request comes from this computer itself: not another device, a proxy or another site's page. */
export function localReview(req: IncomingMessage) {
  const ip = req.socket.remoteAddress
  return (
    (ip === '127.0.0.1' || ip === '::1' || ip === '::ffff:127.0.0.1') &&
    /^(?:127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(req.headers.host ?? '') &&
    !req.headers.forwarded &&
    !req.headers['x-forwarded-for'] &&
    !req.headers['x-forwarded-host'] &&
    !['cross-site', 'same-site'].includes(String(req.headers['sec-fetch-site']))
  )
}
