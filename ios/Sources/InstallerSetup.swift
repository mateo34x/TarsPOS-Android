import UIKit
import SwiftUI
struct InstallerSetup:View{
    @EnvironmentObject var pos:POS
    @Environment(\.dismiss) var dismiss
    @State private var host=""
    @State private var key=""
    @State private var pin=""
    @State private var certificate=""
    @State private var checking=false
    @State private var ready=false
    @State private var error=""
    @State private var copied=""
    var body:some View{
        Form{
            Section("Guía incluida · TARS POS 1.0.14"){
                Text("Servidor compatible: f5af4b2. Los comandos se ejecutan en Termux del Android, no en iPhone. No necesitas regresar al chat.")
                if !copied.isEmpty{Text("Comando copiado: "+copied).font(.caption).foregroundStyle(.secondary)}
            }
            Section("1 · Preparar Android"){
                Text("Instala y abre Termux, Termux:API y Termux:Boot de la misma fuente. Sin borrar datos, configura batería sin restricciones e inicio automático si está disponible.").font(.subheadline)
            }
            Section("2 · Permiso de Termux"){
                Text("Ejecuta este comando en Termux. Concede Run commands in Termux solo a TARS cuando Android lo pida.").font(.subheadline)
                Button("Copiar permiso"){UIPasteboard.general.string="mkdir -p ~/.termux && (touch ~/.termux/termux.properties && sed -i '/^[[:space:]]*allow-external-apps[[:space:]]*=/d' ~/.termux/termux.properties && printf '\\nallow-external-apps = true\\n' >> ~/.termux/termux.properties) && termux-reload-settings";copied="Copiar permiso"}
            }
            Section("3 · Instalación nueva"){
                Text("Solo para un Android sin POS instalado. Descarga la versión fija del servidor compatible con esta app. Nombre y dirección del negocio; WhatsApp ahora: n; copiar clave: s. Si ya existe una instalación, el comando se detiene.").font(.subheadline)
                Button("Copiar instalación nueva"){UIPasteboard.general.string="(set -e; umask 077; if [ -e \"$HOME/.tars-pos-installer\" ] || [ -L \"$HOME/.tars-pos-installer\" ] || [ -e \"$HOME/TARS-POS\" ] || [ -L \"$HOME/TARS-POS\" ]; then echo 'Ya existe una preparación. Usa Reanudar instalación interrumpida; no se borrarán datos.'; exit 1; fi; echo 'TARS POS · comprobando archivos de instalación'; command -v git >/dev/null || pkg install git -y; pin=f5af4b22e075acdbf8d89f0e5a97070c191b0b7e; base=\"$HOME/TARS-POS\"; d=; for c in \"$base\" \"$base\"-Resume.* \"$base\"-Update.*; do if [ ! -L \"$c\" ] && [ -d \"$c/.git\" ] && [ \"$(git -C \"$c\" rev-parse HEAD 2>/dev/null)\" = \"$pin\" ] && st=$(git -C \"$c\" status --porcelain --untracked-files=no) && [ -z \"$st\" ] && [ -f \"$c/server/installer/install.sh\" ]; then d=\"$c\"; break; fi; done; if [ -z \"$d\" ]; then echo 'Descarga incompleta, modificada o de otra versión. Se conservará y se descargará una copia verificada.'; while true; do d=$(mktemp -d \"$base-Resume.XXXXXX\"); if git clone --branch integration/pos-termux-20261217 --single-branch https://github.com/mateo34x/TarsPOS-Android.git \"$d\" && git -C \"$d\" checkout --detach \"$pin\" && [ \"$(git -C \"$d\" rev-parse HEAD)\" = \"$pin\" ]; then break; fi; echo 'Descarga no confirmada. No se modificaron los datos.'; read -r -p 'Enter para reintentar aquí, q para salir: ' retry || exit 1; [ \"$retry\" != q ] && [ \"$retry\" != Q ] || exit 1; done; if [ ! -e \"$base\" ] && [ ! -L \"$base\" ]; then mv -T -n \"$d\" \"$base\"; if [ ! -e \"$d\" ]; then d=\"$base\"; fi; fi; fi; echo 'Archivos verificados; continuando asistente POS.'; bash \"$d/server/installer/install.sh\" all)";copied="Copiar instalación nueva"}
            }
            Section("Actualizar POS existente"){
                Text("Actualiza con respaldo, sin borrar ventas, sesión ni claves.").font(.subheadline)
                Button("Copiar actualización"){UIPasteboard.general.string="(set -e; test -d ~/.tars-pos-installer; pkg install git -y; d=$(mktemp -d ~/TARS-POS-Update.XXXXXX); git clone --branch integration/pos-termux-20261217 --single-branch https://github.com/mateo34x/TarsPOS-Android.git \"$d\"; git -C \"$d\" checkout --detach f5af4b22e075acdbf8d89f0e5a97070c191b0b7e; bash \"$d/server/installer/upgrade.sh\")";copied="Actualizar servidor"}
            }
            Section("Reanudar instalación interrumpida"){
                Text("Recupera descargas incompletas o de otra versión y continúa los pasos pendientes. Conserva datos y claves; no elimina bloqueos de procesos activos. Sigue las instrucciones del mismo asistente.").font(.subheadline)
                Button("Copiar reanudación"){UIPasteboard.general.string="(set -e; umask 077; echo 'TARS POS · comprobando archivos de instalación'; command -v git >/dev/null || pkg install git -y; pin=f5af4b22e075acdbf8d89f0e5a97070c191b0b7e; base=\"$HOME/TARS-POS\"; d=; for c in \"$base\" \"$base\"-Resume.* \"$base\"-Update.*; do if [ ! -L \"$c\" ] && [ -d \"$c/.git\" ] && [ \"$(git -C \"$c\" rev-parse HEAD 2>/dev/null)\" = \"$pin\" ] && st=$(git -C \"$c\" status --porcelain --untracked-files=no) && [ -z \"$st\" ] && [ -f \"$c/server/installer/install.sh\" ]; then d=\"$c\"; break; fi; done; if [ -z \"$d\" ]; then echo 'Descarga incompleta, modificada o de otra versión. Se conservará y se descargará una copia verificada.'; while true; do d=$(mktemp -d \"$base-Resume.XXXXXX\"); if git clone --branch integration/pos-termux-20261217 --single-branch https://github.com/mateo34x/TarsPOS-Android.git \"$d\" && git -C \"$d\" checkout --detach \"$pin\" && [ \"$(git -C \"$d\" rev-parse HEAD)\" = \"$pin\" ]; then break; fi; echo 'Descarga no confirmada. No se modificaron los datos.'; read -r -p 'Enter para reintentar aquí, q para salir: ' retry || exit 1; [ \"$retry\" != q ] && [ \"$retry\" != Q ] || exit 1; done; if [ ! -e \"$base\" ] && [ ! -L \"$base\" ]; then mv -T -n \"$d\" \"$base\"; if [ ! -e \"$d\" ]; then d=\"$base\"; fi; fi; fi; echo 'Archivos verificados; continuando asistente POS.'; bash \"$d/server/installer/install.sh\" all)";copied="Copiar reanudación"}
            }
            Section("4 · Conectar Android"){
                Text("Abre TARS POS e introduce 127.0.0.1 y la clave individual que muestra Termux. No compartas esa clave fuera del negocio.").font(.subheadline)
            }
            Section("5 · Central y WhatsApp"){
                Text("En Control del servidor vincula Central con el código del negocio POS; luego WhatsApp con su número y código. No necesitas comandos adicionales. No reutilices un código consumido ni una cuenta de otro negocio.").font(.subheadline)
            }
            Section("6 · Wi-Fi local"){
                Text("En el Android servidor, Configuración técnica > Habilitar acceso por Wi-Fi. Concede el permiso Termux. Si no funciona, usa este comando manual; conserva datos y claves. No necesita Cloudflare.").font(.subheadline)
                Button("Copiar alternativa Wi-Fi"){UIPasteboard.general.string="(set -e; umask 077; test -d \"$HOME/.tars-pos-installer\" || { echo 'Completa primero la instalación local.'; exit 1; }; echo 'TARS POS · comprobando archivos de instalación'; command -v git >/dev/null || pkg install git -y; pin=f5af4b22e075acdbf8d89f0e5a97070c191b0b7e; base=\"$HOME/TARS-POS\"; d=; for c in \"$base\" \"$base\"-Resume.* \"$base\"-Update.*; do if [ ! -L \"$c\" ] && [ -d \"$c/.git\" ] && [ \"$(git -C \"$c\" rev-parse HEAD 2>/dev/null)\" = \"$pin\" ] && st=$(git -C \"$c\" status --porcelain --untracked-files=no) && [ -z \"$st\" ] && [ -f \"$c/server/installer/setup-remote.sh\" ]; then d=\"$c\"; break; fi; done; if [ -z \"$d\" ]; then echo 'Descarga incompleta, modificada o de otra versión. Se conservará y se descargará una copia verificada.'; while true; do d=$(mktemp -d \"$base-Resume.XXXXXX\"); if git clone --branch integration/pos-termux-20261217 --single-branch https://github.com/mateo34x/TarsPOS-Android.git \"$d\" && git -C \"$d\" checkout --detach \"$pin\" && [ \"$(git -C \"$d\" rev-parse HEAD)\" = \"$pin\" ]; then break; fi; echo 'Descarga no confirmada. No se modificaron los datos.'; read -r -p 'Enter para reintentar aquí, q para salir: ' retry || exit 1; [ \"$retry\" != q ] && [ \"$retry\" != Q ] || exit 1; done; if [ ! -e \"$base\" ] && [ ! -L \"$base\" ]; then mv -T -n \"$d\" \"$base\"; if [ ! -e \"$d\" ]; then d=\"$base\"; fi; fi; fi; echo 'Archivos verificados; continuando asistente POS.'; bash \"$d/server/installer/setup-remote.sh\" --local)";copied="Copiar alternativa Wi-Fi"}
            }
            Section("7 · Conectar otro dispositivo"){
                Text("Misma Wi-Fi: URL https://IP-del-servidor:8766, huella SHA-256 y clave HTTPS. Reserva la IP en el router. Prueba con Cloudflare One apagado. En iPhone permite Red local.").font(.subheadline)
            }
            Section("8 · Acceso remoto opcional"){
                Text("Solo con negocio vinculado y acceso privado preparado en Central con IP reservada y correo autorizado. El comando configura el conector. Prueba con Cloudflare One desde datos móviles; no publiques puertos del router.").font(.subheadline)
                Button("Copiar configuración remota"){UIPasteboard.general.string="(set -e; umask 077; test -d \"$HOME/.tars-pos-installer\" || { echo 'Completa primero la instalación local.'; exit 1; }; echo 'TARS POS · comprobando archivos de instalación'; command -v git >/dev/null || pkg install git -y; pin=f5af4b22e075acdbf8d89f0e5a97070c191b0b7e; base=\"$HOME/TARS-POS\"; d=; for c in \"$base\" \"$base\"-Resume.* \"$base\"-Update.*; do if [ ! -L \"$c\" ] && [ -d \"$c/.git\" ] && [ \"$(git -C \"$c\" rev-parse HEAD 2>/dev/null)\" = \"$pin\" ] && st=$(git -C \"$c\" status --porcelain --untracked-files=no) && [ -z \"$st\" ] && [ -f \"$c/server/installer/setup-remote.sh\" ]; then d=\"$c\"; break; fi; done; if [ -z \"$d\" ]; then echo 'Descarga incompleta, modificada o de otra versión. Se conservará y se descargará una copia verificada.'; while true; do d=$(mktemp -d \"$base-Resume.XXXXXX\"); if git clone --branch integration/pos-termux-20261217 --single-branch https://github.com/mateo34x/TarsPOS-Android.git \"$d\" && git -C \"$d\" checkout --detach \"$pin\" && [ \"$(git -C \"$d\" rev-parse HEAD)\" = \"$pin\" ]; then break; fi; echo 'Descarga no confirmada. No se modificaron los datos.'; read -r -p 'Enter para reintentar aquí, q para salir: ' retry || exit 1; [ \"$retry\" != q ] && [ \"$retry\" != Q ] || exit 1; done; if [ ! -e \"$base\" ] && [ ! -L \"$base\" ]; then mv -T -n \"$d\" \"$base\"; if [ ! -e \"$d\" ]; then d=\"$base\"; fi; fi; fi; echo 'Archivos verificados; continuando asistente POS.'; bash \"$d/server/installer/setup-remote.sh\" --remote)";copied="Copiar configuración remota"}
            }
            Section("9 · Diagnóstico"){
                Text("Consulta los servicios sin mostrar las claves. Los servicios TLS o túnel pueden no existir si no habilitaste esas funciones. Comprueba modo Pruebas, WhatsApp, impresora y reinicio físico antes de operar.").font(.subheadline)
                Button("Copiar diagnóstico"){UIPasteboard.general.string="sv status tars-installer-pos tars-installer-control tars-private-tls tars-private-tunnel tars-central-agent";copied="Copiar diagnóstico"}
            }
            Section("Servidor preparado"){
                Toggle("Servidor y HTTPS local o remoto preparados",isOn:$ready)
            }
            Section("Conectar este iPhone"){
                TextField("https://IP-privada:8766",text:$host).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                SecureField("Clave individual",text:$key).textInputAutocapitalization(.never).autocorrectionDisabled()
                TextField("Huella SHA-256",text:$pin).textInputAutocapitalization(.never).autocorrectionDisabled()
                TextField("Certificado PEM verificado (opcional)",text:$certificate,axis:.vertical).textInputAutocapitalization(.never).autocorrectionDisabled()
                Text("Copia la huella directamente del Android. Misma Wi-Fi sin VPN; desde otra red usa Cloudflare One autorizado. No se aceptan certificados diferentes.")
                    .font(.footnote)
                Button("Probar y guardar conexión"){
                    Task {
                        checking=true
                        defer{checking=false}
                        let origin=host, apiKey=key, fingerprint=pin, pem=certificate
                        do {
                            _ = try await pos.probePrivate(origin,apiKey,fingerprint,pem)
                            guard host==origin,key==apiKey,pin==fingerprint,certificate==pem else{return}
                            try pos.configurePrivate(origin,apiKey,fingerprint,pem)
                            key="";pin="";certificate="";error=""
                            await pos.refresh()
                            dismiss()
                        }catch{self.error=error.localizedDescription}
                    }
                }.disabled(!ready || checking || host.isEmpty || key.isEmpty || (pin.isEmpty && certificate.isEmpty) || pos.busy || pos.pendingSale != nil)
                if !error.isEmpty{Text(error).foregroundStyle(.red)}
            }
            Section("Validación final"){
                Text("Comienza en modo Pruebas. Confirma negocio, catálogo y acceso antes de usar Real. Nunca reutilices la sesión o clave de otro negocio.")
                Text("Se conserva un perfil activo. Si hay una venta pendiente, resuélvela antes de cambiar servidor.")
            }
        }.navigationTitle("Instalación TARS POS").navigationBarTitleDisplayMode(.inline)
    }
}
