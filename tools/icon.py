"""Package the linked SVG artwork into a multi-resolution macOS icon with Inkscape."""
from pathlib import Path
import struct
import subprocess

root = Path(__file__).resolve().parents[1]
source = root / 'art/ReelShelf.svg'
sizes = {
    'icp4': 16, 'icp5': 32, 'icp6': 64, 'ic07': 128, 'ic08': 256, 'ic09': 512,
    'ic11': 32, 'ic12': 64, 'ic13': 256, 'ic14': 512, 'ic10': 1024,
}
frames = {}
icon = bytearray()
for key, size in sizes.items():
    if size not in frames:
        frames[size] = subprocess.check_output([
            'inkscape', str(source), '-w', str(size), '-h', str(size),
            '--export-type=png', '-o', '-',
        ])
    data = frames[size]
    assert data.startswith(b'\x89PNG')
    icon += struct.pack('>4sI', key.encode(), len(data) + 8) + data
(root / 'art/ReelShelf.icns').write_bytes(struct.pack('>4sI', b'icns', len(icon) + 8) + icon)
