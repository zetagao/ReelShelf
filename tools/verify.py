"""Offline consistency checks for Mac bundles produced on Linux.
Verifies ad-hoc CodeDirectory pages and sealed resources. This does not
validate an Apple identity, Gatekeeper, runtime loading or notarization.
"""
from pathlib import Path
import hashlib, plistlib, sys, struct, os, json

bundle = Path(sys.argv[1]).resolve()
architecture = sys.argv[2]
cpu = {'arm64':0x100000c, 'x64':0x1000007}[architecture]
hashes = {}

def digest(b):
    return hashlib.sha256(b).digest()

def check_binary(file):
    data = file.read_bytes()
    magic, cputype, _, _, count = struct.unpack_from('<5I',data)
    assert magic == 0xfeedfacf and cputype == cpu, file
    pos = 32
    for _ in range(count):
        cmd, size = struct.unpack_from('<II',data,pos)
        if cmd == 0x1d:
            start, length = struct.unpack_from('<II',data,pos+8)
            break
        pos += size
    else:
        raise ValueError('No signature for '+str(file))
    sig=data[start:start+length]
    magic, total, n = struct.unpack_from('>III', sig)
    assert magic == 0xfade0cc0 and total<=length, file
    slots={}
    for i in range(n):
        slot, off = struct.unpack_from('>II',sig,12+i*8)
        sz=struct.unpack_from('>I',sig,off+4)[0]
        slots[slot]=sig[off:off+sz]
    cd=slots[0]
    magic, size, version, flags, table, _, specials, pages, limit, hashlen, kind, _, exponent = struct.unpack_from('>9I4B',cd)
    assert magic==0xfade0c02 and size==len(cd) and flags&2, file
    assert hashlen==32 and kind==2 and start==limit, file
    step=1<<exponent
    assert pages==(limit+step-1)//step, file
    for i in range(pages):
        assert digest(data[i*step:min((i+1)*step,limit)])==cd[table+i*32:table+(i+1)*32], (file,i)
    base=file.parent.parent if file.parent.name=='MacOS' else file.parent
    info=base/'Info.plist' if file.parent.name=='MacOS' else base/'Resources/Info.plist'
    resources=base/'_CodeSignature/CodeResources'
    for i,p in [(1,info),(3,resources)]:
        if specials>=i and p.exists():
            slots[i]=p.read_bytes()
    for slot,b in slots.items():
        if 0<slot<=specials:
            assert digest(b)==cd[table-slot*32:table-(slot-1)*32], (file,slot)
    hashes[file.resolve()]=digest(cd)[:20]

for f in bundle.rglob('*'):
    if not f.is_symlink() and f.is_file():
        with f.open('rb') as stream:
            if stream.read(4)==b'\xcf\xfa\xed\xfe':check_binary(f)
assert (bundle/'Contents/MacOS/ReelShelf') in hashes
sealed=0
for f in bundle.rglob('CodeResources'):
    if f.parent.name!='_CodeSignature':continue
    base=f.parent.parent
    for rel,props in plistlib.loads(f.read_bytes())['files2'].items():
        target=base/rel
        if 'hash2' in props:assert digest(target.read_bytes())==props['hash2'],target
        elif 'symlink' in props:assert os.readlink(target)==props['symlink'],target
        elif 'cdhash' in props:
            if target.suffix=='.framework':target=target/target.stem
            if target.suffix=='.app':target=target/'Contents/MacOS'/target.stem
            assert hashes[target.resolve()]==props['cdhash'], target
        else:raise ValueError(rel)
        sealed+=1
info=plistlib.loads((bundle/'Contents/Info.plist').read_bytes())
assert info['CFBundleIdentifier']=='local.reelshelf.desktop'
release = json.loads((Path(__file__).resolve().parents[1]/'package.json').read_text())['version']
assert info['CFBundleShortVersionString']==release
assert info['LSMinimumSystemVersion']=='13.0'
types=info['CFBundleDocumentTypes'][0]
assert types['LSHandlerRank']=='Alternate' and types['CFBundleTypeRole']=='Viewer'
assert {'public.mpeg-4','com.apple.quicktime-movie'}.issubset(types['LSItemContentTypes'])
art=Path(__file__).resolve().parents[1]/'art/ReelShelf.icns'
assert (bundle/'Contents/Resources'/info['CFBundleIconFile']).read_bytes()==art.read_bytes()
resources=bundle/'Contents/Resources/app'
assert json.loads((resources/'package.json').read_text())['version']==release
for source in (Path(__file__).resolve().parents[1]/'app').iterdir():
    if source.is_file(): assert (resources/'app'/source.name).read_bytes()==source.read_bytes(),source
assert os.access(bundle/'Contents/MacOS/ReelShelf', os.X_OK)
assert not (resources/'test').exists()
assert (bundle/'Contents/Resources/app/node_modules/mediainfo.js/dist/MediaInfoModule.wasm').is_file()
print(architecture,len(hashes),'Mach-O binaries checked;',sealed,'sealed entries checked')
