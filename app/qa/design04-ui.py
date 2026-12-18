"""Exercise the compiled POS app against an isolated commercial API."""
import json
import pathlib
import re
import struct
import subprocess
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET
import zlib

OUTPUT = pathlib.Path(sys.argv[1])
REFERENCE = sys.argv[2] == '--reference'
ACCESS = '' if REFERENCE else pathlib.Path(sys.argv[2]).read_text().strip()
PACKAGE = 'com.tars.pos.installer'


def adb(*args):
    return subprocess.check_output(['adb', *args], timeout=30)


def tree():
    adb('shell', 'uiautomator', 'dump', '/sdcard/tars-qa.xml')
    return ET.fromstring(adb('shell', 'cat', '/sdcard/tars-qa.xml'))


def find(root, label):
    return next((node for node in root.iter('node')
                 if label in (node.get('text'), node.get('content-desc'))), None)


def wait_for(label):
    end = time.monotonic() + 25
    while time.monotonic() < end:
        node = find(tree(), label)
        if node is not None:
            return node
    raise AssertionError(f'No apareció {label!r}')


def tap(node):
    left, top, right, bottom = map(int, re.findall(r'\d+', node.get('bounds')))
    adb('shell', 'input', 'tap', str((left + right) // 2), str((top + bottom) // 2))


def shot(name):
    (OUTPUT / f'{name}.png').write_bytes(adb('exec-out', 'screencap', '-p'))


def dashboard():
    req = urllib.request.Request(
        'http://127.0.0.1:8766/api/dashboard?mode=test',
        headers={'Authorization': f'Bearer {ACCESS}'})
    with urllib.request.urlopen(req, timeout=5) as response:
        return json.load(response)


def choose_photo():
    name = 'foto-producto-qa.png'
    file = OUTPUT.parent / name
    def chunk(kind, data):
        return struct.pack('>I', len(data)) + kind + data + struct.pack('>I', zlib.crc32(kind + data))

    size = 64
    header = struct.pack('>IIBBBBB', size, size, 8, 2, 0, 0, 0)
    stripe = bytes([0]) + bytes([104, 173, 121]) * size
    other = bytes([0]) + bytes([63, 136, 205]) * size
    pixels = zlib.compress(stripe * (size // 2) + other * (size // 2))
    file.write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', header)
                     + chunk(b'IDAT', pixels) + chunk(b'IEND', b''))
    dest = f'/sdcard/Download/{name}'
    adb('push', str(file), dest)
    adb('shell', 'am', 'broadcast', '-a', 'android.intent.action.MEDIA_SCANNER_SCAN_FILE', '-d', f'file://{dest}')
    tap(wait_for('Añadir foto'))
    wait_for('Recent images')
    root = tree()
    photo = find(root, name)
    if photo is None:
        list_view = next((node for node in root.iter('node') if
                          node.get('content-desc') in ('List view', 'Switch to list view') or
                          node.get('resource-id', '').endswith('/menu_list')), None)
        if list_view is not None:
            tap(list_view)
            photo = wait_for(name)
    if photo is not None:
        tap(photo)
    else:
        # The fresh emulator has exactly one imported image. DocumentsUI's grid
        # hides the filename, so use its first tile below the section heading.
        heading = wait_for('Recent images')
        left, _, _, bottom = map(int, re.findall(r'\d+', heading.get('bounds')))
        display = adb('shell', 'wm', 'size').decode()
        width = int(re.findall(r'(\d+)x\d+', display)[-1])
        adb('shell', 'input', 'tap', str(left + width // 8), str(bottom + width // 5))
    wait_for('Cambiar foto')
    shot('editor-con-foto')


def main():
    adb('reverse', 'tcp:8766', 'tcp:8766')
    adb('shell', 'am', 'start', '-W', '-n', f'{PACKAGE}/com.tars.pos.MainActivity')
    key = [node for node in tree().iter('node') if node.get('password') == 'true']
    assert len(key) == 1, 'El inicio de sesión debe tener un campo protegido'
    tap(key[0])
    adb('shell', 'input', 'text', ACCESS)
    adb('shell', 'input', 'keyevent', '4')
    tap(wait_for('Conectar'))
    wait_for('Nueva venta')
    root = tree()
    assert find(root, 'Conexión al servidor') is None
    assert find(root, '127.0.0.1') is None
    shot('inicio')
    tap(wait_for('Ajustes'))
    tap(wait_for('Productos'))
    wait_for('Café')
    fab = wait_for('Añadir producto')
    shot('catalogo')
    tap(fab)
    wait_for('Guardar cambios')
    shot('editor')
    choose_photo()
    fields = [node for node in tree().iter('node') if node.get('class') == 'android.widget.EditText']
    assert len(fields) == 2, 'El editor debe mostrar nombre y precio'
    tap(fields[0])
    adb('shell', 'input', 'text', 'ProductoQA')
    adb('shell', 'input', 'keyevent', '4')
    fields = [node for node in tree().iter('node') if node.get('class') == 'android.widget.EditText']
    tap(fields[1])
    adb('shell', 'input', 'text', '9900')
    adb('shell', 'input', 'keyevent', '4')
    tap(wait_for('Guardar cambios'))
    wait_for('¡Listo!')
    assert any(item['name'] == 'ProductoQA' and item['price'] == 9900
               for item in dashboard()['products'])
    files = adb('shell', 'run-as', PACKAGE, 'ls', 'files').decode()
    assert any(path.startswith('product-') and path.endswith('.jpg') for path in files.splitlines())
    time.sleep(2.5)
    adb('shell', 'input', 'swipe', '120', '650', '120', '380', '350')
    assert find(tree(), 'Añadir producto') is None
    shot('catalogo-desplazado')
    adb('shell', 'wm', 'size', '720x1440')
    adb('shell', 'wm', 'density', '360')
    wait_for('Café')
    assert find(tree(), 'Productos') is not None
    shot('pantalla-estrecha')
    adb('shell', 'wm', 'size', 'reset')
    adb('shell', 'wm', 'density', 'reset')
    print('Conexión, escritura en catálogo, foto local, FAB y tamaño de pantalla verificados.')


def reference():
    adb('shell', 'am', 'start', '-W', '-n', f'{PACKAGE}.designlab/com.tars.pos.MainActivity')
    wait_for('Nueva venta')
    shot('referencia-inicio')
    tap(wait_for('Ajustes'))
    tap(wait_for('Productos'))
    fab = wait_for('Añadir producto')
    shot('referencia-catalogo')
    tap(fab)
    wait_for('Guardar cambios')
    shot('referencia-editor')


try:
    reference() if REFERENCE else main()
except Exception:
    shot('error-referencia' if REFERENCE else 'error')
    raise
