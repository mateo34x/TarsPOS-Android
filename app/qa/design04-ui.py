"""Exercise the compiled POS app against an isolated commercial API."""
import json
import pathlib
import re
import subprocess
import sys
import time
import urllib.request
import xml.etree.ElementTree as ET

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
    print('Conexión, escritura en catálogo, editor, FAB y tamaño de pantalla verificados.')


def reference():
    adb('shell', 'am', 'start', '-W', '-n', f'{PACKAGE}.designlab/com.tars.pos.MainActivity')
    wait_for('Nueva venta')
    shot('referencia-inicio')
    tap(wait_for('Ajustes'))
    tap(wait_for('Productos'))
    shot('referencia-catalogo')
    tap(wait_for('Añadir producto'))
    wait_for('Guardar cambios')
    shot('referencia-editor')


try:
    reference() if REFERENCE else main()
except Exception:
    shot('error-referencia' if REFERENCE else 'error')
    raise
