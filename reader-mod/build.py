"""Packs reader.js into dist/build_helper_reader_dir.vpk. Usage: python -I reader-mod/build.py
base/ holds two compiled files from the CC0 mod Build Auto-Level by SkyAxe (gamebanana.com/mods/727925): the game's
data feed layout with one script line added, and an empty shell for the script. Its script itself is not used."""
import hashlib, os, struct, zlib
HERE = os.path.dirname(os.path.abspath(__file__))
read = lambda n: open(os.path.join(HERE, n), 'rb').read()

def script(shell, js):
    offset, count = struct.unpack_from('<II', shell, 8)
    for i in range(count):
        pos = 8 + offset + i * 12
        kind, rel, size = struct.unpack_from('<4sII', shell, pos)
        if kind == b'DATA':
            start = pos + 4 + rel
            assert start + size == len(shell), 'unexpected shell'
            out = bytearray(shell[:start] + js)
            struct.pack_into('<I', out, pos + 8, len(js)); struct.pack_into('<I', out, 0, len(out))
            return bytes(out)
    raise SystemExit('no DATA block')

def vpk(files):
    tree, data = b'', b''
    for path, blob in files:
        folder, name = path.rsplit('/', 1); stem, ext = name.rsplit('.', 1)
        tree += b'\0'.join(s.encode() for s in (ext, folder, stem)) + b'\0'
        tree += struct.pack('<IHHIIH', zlib.crc32(blob), 0, 0x7fff, len(data), len(blob), 0xffff) + b'\0\0'
        data += blob
    tree += b'\0'
    body = struct.pack('<7I', 0x55aa1234, 2, len(tree), len(data), 0, 48, 0) + tree + data
    body += hashlib.md5(tree).digest() + hashlib.md5(b'').digest()
    return body + hashlib.md5(body).digest()

js = read('reader.js')
for bad in (b'DispatchEvent', b'SetURL', b'AsyncWebRequest', b'CreatePanel', b'ConCommand'):
    assert bad not in js, f'the reader may only read, found {bad.decode()}'
blob = vpk([('panorama/layout/hud_data_feed.vxml_c', read('base/hud_data_feed.vxml_c')),
            ('panorama/scripts/build_autolevel.vjs_c', script(read('base/build_autolevel.vjs_c'), js))])
out = os.path.join(HERE, 'dist', 'build_helper_reader_dir.vpk')
open(out, 'wb').write(blob); print('wrote', out, len(blob))
