"""File-like object over HTTP range requests, for h5py. Follows the
Earthdata redirect once; the proxy adds the token to the NISAR host."""
import io, requests, os, threading

class RangeFile(io.RawIOBase):
    session = None
    def __init__(self, url, block=4 << 20):
        if RangeFile.session is None: RangeFile.session = requests.Session()
        s = RangeFile.session
        import time
        for t in range(2):
            try:
                r = s.get(url, headers={"Range": "bytes=0-0"}, allow_redirects=True, timeout=120)
                r.raise_for_status(); break
            except Exception:
                if t == 1: raise
                time.sleep(5 * (t + 1))
        self.url = r.url  # signed CloudFront URL
        self.size = int(r.headers["Content-Range"].split("/")[1])
        self.s, self.block, self.pos, self.cache = s, block, 0, {}
        self.fetched = 0
    def readable(self): return True
    def seekable(self): return True
    def tell(self): return self.pos
    def seek(self, off, whence=0):
        self.pos = off if whence == 0 else self.pos + off if whence == 1 else self.size + off
        return self.pos
    def _blk(self, i):
        if i not in self.cache:
            a = i * self.block; b = min(self.size, a + self.block) - 1
            for t in range(4):
                try:
                    r = self.s.get(self.url, headers={"Range": f"bytes={a}-{b}"}, timeout=120)
                    r.raise_for_status(); break
                except Exception:
                    if t == 3: raise
                    __import__("time").sleep(3 * (t + 1))
            self.cache[i] = r.content; self.fetched += len(r.content)
            if len(self.cache) > 400: self.cache.pop(next(iter(self.cache)))
        return self.cache[i]
    def readinto(self, buf):
        n = min(len(buf), self.size - self.pos)
        if n <= 0: return 0
        out = bytearray(); p = self.pos
        while len(out) < n:
            i = p // self.block; d = self._blk(i); o = p - i * self.block
            take = d[o:o + n - len(out)]; out += take; p += len(take)
        buf[:n] = out; self.pos += n
        return n
