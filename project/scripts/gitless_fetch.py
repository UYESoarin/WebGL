#!/usr/bin/env python3
"""极简 git smart-HTTP 客户端：只为了在本机 schannel 无法握手的情况下
（curl/git 报 SEC_E_NO_CREDENTIALS，但 python 的 OpenSSL 栈可以）把一个
远程仓库 depth=1 拉下来并解析 pack，用于阅读源码。

用法：
  python gitless_fetch.py <url> <out_dir> [--list] [--cat path]

  <url>       https://git.patch.gg/blendi/painted-valley.git
  <out_dir>   对象缓存目录（解压后的对象按 sha 存成文件）
  --list      只打印文件树（路径 + 大小）
  --cat P    打印某个文件内容
"""
import os
import ssl
import hashlib
import sys
import zlib
import struct
import urllib.request

UA = {'User-Agent': 'git/2.44.0', 'Accept': '*/*'}
CTX = ssl.create_default_context()


def pkt_decode(buf: bytes):
    """把 pkt-line 流拆成 payload 列表（flush 记为 None）。"""
    out, i, n = [], 0, len(buf)
    while i + 4 <= n:
        try:
            ln = int(buf[i:i + 4], 16)
        except ValueError:
            break
        if ln == 0:
            out.append(None)
            i += 4
            continue
        out.append(buf[i + 4:i + ln])
        i += ln
    return out


def advertise(url: str):
    url = url.rstrip('/')
    req = urllib.request.Request(url + '/info/refs?service=git-upload-pack', headers=UA)
    with urllib.request.urlopen(req, timeout=60, context=CTX) as r:
        body = r.read()
    refs = {}
    caps = []
    for payload in pkt_decode(body):
        if not payload:
            continue
        text = payload.decode('utf-8', 'replace').strip()
        if text.startswith('# service='):
            continue
        if '\x00' in payload.decode('utf-8', 'replace'):
            line, cap = text.split('\x00', 1)
            caps = cap.split()
        else:
            line = text
        parts = line.split(' ')
        if len(parts) == 2 and len(parts[0]) == 40:
            refs[parts[1]] = parts[0]
    return refs, caps


def fetch_pack(url: str, sha: str, out_path: str):
    url = url.rstrip('/')
    def pkt(text):
        payload = text.encode()
        return ('%04x' % (len(payload) + 4)).encode() + payload

    body = pkt('want %s multi_ack_detailed no-progress side-band-64k thin-pack ofs-delta agent=git/2.44.0\n' % sha)
    body += pkt('deepen 1\n')
    body += b'0000'
    body += pkt('done\n')
    req = urllib.request.Request(
        url + '/git-upload-pack',
        data=body,
        headers={
            'User-Agent': 'git/2.44.0',
            'Content-Type': 'application/x-git-upload-pack-request',
            'Accept': 'application/x-git-upload-pack-result',
        },
        method='POST',
    )
    total = 0
    with urllib.request.urlopen(req, timeout=300, context=CTX) as r, open(out_path, 'wb') as f:
        pending = b''
        while True:
            chunk = r.read(65536)
            if not chunk:
                break
            pending += chunk
            while len(pending) >= 4:
                try:
                    ln = int(pending[:4], 16)
                except ValueError:
                    pending = b''
                    break
                if ln == 0:
                    pending = pending[4:]
                    continue
                if len(pending) < ln:
                    break
                payload = pending[4:ln]
                pending = pending[ln:]
                if not payload:
                    continue
                band, data = payload[0], payload[1:]
                if band == 1:
                    f.write(data)
                    total += len(data)
                elif band == 3:
                    raise RuntimeError('server: ' + data.decode('utf-8', 'replace'))
    return total


class Obj:
    __slots__ = ('type', 'data')

    def __init__(self, t, d):
        self.type, self.data = t, d


def read_object(pack: bytes, i: int):
    b = pack[i]
    i += 1
    typ = (b >> 4) & 7
    size = b & 0x0F
    shift = 4
    while b & 0x80:
        b = pack[i]
        i += 1
        size |= (b & 0x7F) << shift
        shift += 7
    base = None
    if typ == 6:  # ofs-delta
        b = pack[i]
        i += 1
        off = b & 0x7F
        while b & 0x80:
            b = pack[i]
            i += 1
            off = ((off + 1) << 7) | (b & 0x7F)
        base = ('ofs', off)
    elif typ == 7:  # ref-delta
        base = ('ref', pack[i:i + 20].hex())
        i += 20
    d = zlib.decompressobj()
    out = bytearray()
    while not d.eof:
        chunk = pack[i:i + 65536]
        if not chunk:
            break
        out += d.decompress(chunk)
        consumed = len(chunk) - len(d.unused_data)
        i += consumed
        if d.eof:
            break
    return typ, bytes(out), base, i


def apply_delta(base: bytes, delta: bytes) -> bytes:
    i = 0
    src_size, i = read_size(delta, i)
    tgt_size, i = read_size(delta, i)
    if src_size != len(base):
        raise ValueError('delta source size mismatch')
    out = bytearray()
    while i < len(delta):
        op = delta[i]
        i += 1
        if op & 0x80:
            off = size = 0
            for bit in range(4):
                if op & (1 << bit):
                    off |= delta[i] << (8 * bit)
                    i += 1
            for bit in range(3):
                if op & (1 << (4 + bit)):
                    size |= delta[i] << (8 * bit)
                    i += 1
            size = size or 0x10000
            out += base[off:off + size]
        elif op:
            out += delta[i:i + op]
            i += op
        else:
            raise ValueError('bad delta op')
    return bytes(out)


def read_size(buf, i):
    shift = val = 0
    while True:
        b = buf[i]
        i += 1
        val |= (b & 0x7F) << shift
        shift += 7
        if not b & 0x80:
            return val, i


def parse_pack(pack_path: str, cache_dir: str):
    with open(pack_path, 'rb') as f:
        pack = f.read()
    if pack[:4] != b'PACK':
        raise ValueError('not a pack: %r' % pack[:8])
    version, count = struct.unpack('>II', pack[4:12])
    print('pack v%d, %d objects, %.1f MB' % (version, count, len(pack) / 1e6))
    os.makedirs(cache_dir, exist_ok=True)
    i = 12
    offsets = {}
    order = []
    deltas = {}
    for n in range(count):
        start = i
        typ, data, base, i = read_object(pack, i)
        sha_stub = '%08d' % n
        if base is None:
            obj = Obj({1: 'commit', 2: 'tree', 3: 'blob', 4: 'tag'}.get(typ, 'blob'), data)
            raw = obj.type.encode() + b'\x00' + data
            key = sha_stub
            with open(os.path.join(cache_dir, key), 'wb') as f:
                f.write(raw)
            offsets[start] = ('resolved', obj)
        else:
            deltas[start] = (base, data)
            offsets[start] = ('delta', None)
        order.append(start)
    # 解析 delta（可能链式），按 pack 顺序基本可解（ofs-delta 的 base 一定在更早位置）
    for start in order:
        kind, obj = offsets[start]
        if kind != 'delta':
            continue
        base_ref, delta = deltas[start]
        if base_ref[0] == 'ofs':
            base_start = start - base_ref[1]
            _, base_obj = offsets[base_start]
            if base_obj is None:
                raise ValueError('unresolved base at %d' % base_start)
            base_type, base_data = base_obj.type, base_obj.data
        else:
            raise NotImplementedError('ref-delta not handled')
        data = apply_delta(base_data, delta)
        obj = Obj(base_type, data)
        offsets[start] = ('resolved', obj)
    result = {}
    for start in order:
        _, obj = offsets[start]
        result[start] = obj
    return result, pack


def object_sha(obj) -> str:
    head = ('%s %d\x00' % (obj.type, len(obj.data))).encode()
    return hashlib.sha1(head + obj.data).hexdigest()


def index_by_sha(objects):
    out = {}
    for obj in objects.values():
        out[object_sha(obj)] = obj
    return out


def commit_tree(sha, by_sha):
    obj = by_sha[sha]
    assert obj.type == 'commit', obj.type
    for line in obj.data.split(b'\n'):
        if line.startswith(b'tree '):
            return line[5:].decode()
    raise ValueError('no tree in commit')


def tree_entries(data: bytes):
    i = 0
    out = []
    while i < len(data):
        sp = data.index(b' ', i)
        mode = data[i:sp].decode()
        nul = data.index(b'\x00', sp)
        name = data[sp + 1:nul].decode('utf-8', 'replace')
        sha = data[nul + 1:nul + 21].hex()
        out.append((mode, name, sha))
        i = nul + 21
    return out


def walk_tree(sha, by_sha, prefix='', out=None):
    out = [] if out is None else out
    obj = by_sha.get(sha)
    if obj is None:
        out.append((prefix.rstrip('/') + '/', -1, 'missing'))
        return out
    for mode, name, esha in tree_entries(obj.data):
        path = (prefix + '/' + name) if prefix else name
        if mode == '40000':
            walk_tree(esha, by_sha, path, out)
        elif mode == '160000':
            out.append((path, -1, 'submodule'))
        else:
            child = by_sha.get(esha)
            out.append((path, len(child.data) if child else -1, esha))
    return out


def main():
    url = sys.argv[1]
    out_dir = sys.argv[2]
    mode = sys.argv[3] if len(sys.argv) > 3 else ''
    arg = sys.argv[4] if len(sys.argv) > 4 else ''
    refs, caps = advertise(url)
    print('refs:', list(refs.items())[:5])
    print('caps:', ' '.join(caps[:12]), '...')
    sha = refs.get('HEAD') or list(refs.values())[0]
    pack_path = os.path.join(out_dir, 'repo.pack')
    os.makedirs(out_dir, exist_ok=True)
    print('fetching', sha)
    size = fetch_pack(url, sha, pack_path)
    print('pack bytes: %.2f MB' % (size / 1e6))
    objects, pack = parse_pack(pack_path, os.path.join(out_dir, 'objects'))
    print('parsed objects:', len(objects))
    by_sha = index_by_sha(objects)
    tree = commit_tree(sha, by_sha)
    files = walk_tree(tree, by_sha)
    print('files:', len(files))
    if mode == '--list':
        for path, size, esha in files:
            print('%9s  %s' % (size if size >= 0 else '-', path))
    elif mode == '--cat':
        for path, size, esha in files:
            if path == arg:
                obj = by_sha[esha]
                sys.stdout.write(obj.data.decode('utf-8', 'replace'))
                return
        print('not found:', arg)
    elif mode == '--dump':
        # 把整个树写到 out_dir/src/（文本文件）+ 打印清单
        base = os.path.join(out_dir, 'src')
        for path, size, esha in files:
            if size < 0:
                continue
            obj = by_sha[esha]
            dst = os.path.join(base, path)
            os.makedirs(os.path.dirname(dst), exist_ok=True)
            with open(dst, 'wb') as f:
                f.write(obj.data)
        print('dumped to', base)


if __name__ == '__main__':
    main()
