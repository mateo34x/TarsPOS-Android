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
            Section("Guía incluida · TARS PET 0.0.25"){
                Text("Servidor compatible: ef5c4cd. Los comandos se ejecutan en Termux del Android, no en iPhone. No necesitas regresar al chat.")
                if !copied.isEmpty{Text("Comando copiado: "+copied).font(.caption).foregroundStyle(.secondary)}
            }
            Section("1 · Preparar Android"){
                Text("Instala y abre Termux y Termux:Boot de la misma fuente. Configura batería sin restricciones e inicio automático. Para imprimir instala también Termux:API de la misma fuente. No borres Termux de un negocio existente.").font(.subheadline)
            }
            Section("2 · Permiso de Termux"){
                Text("Ejecuta este comando en Termux. Concede Run commands in Termux solo a TARS cuando Android lo solicite.").font(.subheadline)
                Button("Copiar permiso"){UIPasteboard.general.string="mkdir -p ~/.termux && (touch ~/.termux/termux.properties && sed -i '/^[[:space:]]*allow-external-apps[[:space:]]*=/d' ~/.termux/termux.properties && printf '\\nallow-external-apps = true\\n' >> ~/.termux/termux.properties) && termux-reload-settings";copied="Copiar permiso"}
            }
            Section("3 · Instalación nueva"){
                Text("Solo para un Android sin PET instalado. Descarga el servidor con Caja, Clientes e Historial incluidos; agente 0.0.8-PET. Introduce nombre y dirección. Responde n a configurar iPhone por Wi-Fi para hacerlo desde la app. Si ya hay una instalación, se detiene.").font(.subheadline)
                Button("Copiar instalación nueva"){UIPasteboard.general.string="(set -e; umask 077; if [ -e \"$HOME/.tars-pet\" ] || [ -L \"$HOME/.tars-pet\" ] || [ -e \"$HOME/TARS-Pet\" ] || [ -L \"$HOME/TARS-Pet\" ]; then echo 'Ya existe una preparación. Usa Reanudar instalación interrumpida; no se borrarán datos.'; exit 1; fi; echo 'TARS PET · comprobando archivos de instalación'; command -v git >/dev/null || pkg install git -y; pin=ef5c4cd1bd820ef431f3ca51a499ebd01966217e; base=\"$HOME/TARS-Pet\"; d=; for c in \"$base\" \"$base\"-Resume.* \"$base\"-Update.*; do if [ ! -L \"$c\" ] && [ -d \"$c/.git\" ] && [ \"$(git -C \"$c\" rev-parse HEAD 2>/dev/null)\" = \"$pin\" ] && st=$(git -C \"$c\" status --porcelain --untracked-files=no) && [ -z \"$st\" ] && [ -f \"$c/pet/install.sh\" ]; then d=\"$c\"; break; fi; done; if [ -z \"$d\" ]; then echo 'Descarga incompleta, modificada o de otra versión. Se conservará y se descargará una copia verificada.'; while true; do d=$(mktemp -d \"$base-Resume.XXXXXX\"); if git clone --branch integration/pet-termux-20261217 --single-branch https://github.com/mateo34x/TarsPOS-Android.git \"$d\" && git -C \"$d\" checkout --detach \"$pin\" && [ \"$(git -C \"$d\" rev-parse HEAD)\" = \"$pin\" ]; then break; fi; echo 'Descarga no confirmada. No se modificaron los datos.'; read -r -p 'Enter para reintentar aquí, q para salir: ' retry || exit 1; [ \"$retry\" != q ] && [ \"$retry\" != Q ] || exit 1; done; if [ ! -e \"$base\" ] && [ ! -L \"$base\" ]; then mv -T -n \"$d\" \"$base\"; if [ ! -e \"$d\" ]; then d=\"$base\"; fi; fi; fi; echo 'Archivos verificados; continuando asistente PET.'; bash \"$d/pet/install.sh\")";copied="Copiar instalación nueva"}
            }
            Section("Actualizar PET existente"){
                Text("Respalda y actualiza sin borrar citas, WhatsApp ni Central.").font(.subheadline)
                Button("Copiar actualización"){UIPasteboard.general.string="(set -e; test -f ~/.tars-pet/pet-mode; pkg install git -y; d=$(mktemp -d ~/TARS-Pet-Update.XXXXXX); git clone --branch integration/pet-termux-20261217 --single-branch https://github.com/mateo34x/TarsPOS-Android.git \"$d\"; git -C \"$d\" checkout --detach ef5c4cd1bd820ef431f3ca51a499ebd01966217e; bash \"$d/pet/upgrade-runtime.sh\"; echo \"Actualización correcta. Guarda la ruta $d para preparar la impresora.\")";copied="Actualizar servidor"}
            }
            Section("Preparar impresora USB"){
                Text("Instala Termux:API y prepara el controlador en el Android servidor si no lo hiciste durante la instalación. Después comprueba la impresora desde Control del servidor.")
                Button("Copiar preparación USB"){UIPasteboard.general.string="(set -e; test -f ~/.tars-pet/pet-mode; pkg install git -y; d=$(mktemp -d ~/TARS-Pet-Printer.XXXXXX); git clone --branch integration/pet-termux-20261217 --single-branch https://github.com/mateo34x/TarsPOS-Android.git \"$d\"; git -C \"$d\" checkout --detach ef5c4cd1bd820ef431f3ca51a499ebd01966217e; bash \"$d/pet/prepare-printer.sh\")";copied="Preparar impresora USB"}
            }
            Section("Reanudar instalación interrumpida"){
                Text("Recupera descargas incompletas o de otra versión y continúa los pasos pendientes. Conserva citas y claves; no elimina bloqueos de procesos activos. Sigue las instrucciones del mismo asistente.").font(.subheadline)
                Button("Copiar reanudación"){UIPasteboard.general.string="(set -e; umask 077; echo 'TARS PET · comprobando archivos de instalación'; command -v git >/dev/null || pkg install git -y; pin=ef5c4cd1bd820ef431f3ca51a499ebd01966217e; base=\"$HOME/TARS-Pet\"; d=; for c in \"$base\" \"$base\"-Resume.* \"$base\"-Update.*; do if [ ! -L \"$c\" ] && [ -d \"$c/.git\" ] && [ \"$(git -C \"$c\" rev-parse HEAD 2>/dev/null)\" = \"$pin\" ] && st=$(git -C \"$c\" status --porcelain --untracked-files=no) && [ -z \"$st\" ] && [ -f \"$c/pet/install.sh\" ]; then d=\"$c\"; break; fi; done; if [ -z \"$d\" ]; then echo 'Descarga incompleta, modificada o de otra versión. Se conservará y se descargará una copia verificada.'; while true; do d=$(mktemp -d \"$base-Resume.XXXXXX\"); if git clone --branch integration/pet-termux-20261217 --single-branch https://github.com/mateo34x/TarsPOS-Android.git \"$d\" && git -C \"$d\" checkout --detach \"$pin\" && [ \"$(git -C \"$d\" rev-parse HEAD)\" = \"$pin\" ]; then break; fi; echo 'Descarga no confirmada. No se modificaron los datos.'; read -r -p 'Enter para reintentar aquí, q para salir: ' retry || exit 1; [ \"$retry\" != q ] && [ \"$retry\" != Q ] || exit 1; done; if [ ! -e \"$base\" ] && [ ! -L \"$base\" ]; then mv -T -n \"$d\" \"$base\"; if [ ! -e \"$d\" ]; then d=\"$base\"; fi; fi; fi; echo 'Archivos verificados; continuando asistente PET.'; bash \"$d/pet/install.sh\")";copied="Copiar reanudación"}
            }
            Section("4 · Conectar Android"){
                Text("Abre TARS PET e introduce 127.0.0.1 y la clave individual que muestra Termux. No compartas las claves.").font(.subheadline)
            }
            Section("5 · Central y WhatsApp"){
                Text("En Control del servidor vincula Central con código de negocio PET; después WhatsApp con su número y código. No reutilices códigos ni la cuenta de WhatsApp de POS. No hay comandos adicionales.").font(.subheadline)
            }
            Section("6 · Wi-Fi local"){
                Text("En Android: Configuración técnica > Habilitar acceso por Wi-Fi. Si falla el asistente, ejecuta la alternativa con el servidor actualizado y responde s a configurar iPhone por Wi-Fi local con TLS; introduce la IP del servidor. No borres los datos.").font(.subheadline)
                Button("Copiar alternativa Wi-Fi"){UIPasteboard.general.string="(set -e; umask 077; test -d \"$HOME/.tars-pet\" || { echo 'Completa primero la instalación local.'; exit 1; }; echo 'TARS PET · comprobando archivos de instalación'; command -v git >/dev/null || pkg install git -y; pin=ef5c4cd1bd820ef431f3ca51a499ebd01966217e; base=\"$HOME/TARS-Pet\"; d=; for c in \"$base\" \"$base\"-Resume.* \"$base\"-Update.*; do if [ ! -L \"$c\" ] && [ -d \"$c/.git\" ] && [ \"$(git -C \"$c\" rev-parse HEAD 2>/dev/null)\" = \"$pin\" ] && st=$(git -C \"$c\" status --porcelain --untracked-files=no) && [ -z \"$st\" ] && [ -f \"$c/pet/install.sh\" ]; then d=\"$c\"; break; fi; done; if [ -z \"$d\" ]; then echo 'Descarga incompleta, modificada o de otra versión. Se conservará y se descargará una copia verificada.'; while true; do d=$(mktemp -d \"$base-Resume.XXXXXX\"); if git clone --branch integration/pet-termux-20261217 --single-branch https://github.com/mateo34x/TarsPOS-Android.git \"$d\" && git -C \"$d\" checkout --detach \"$pin\" && [ \"$(git -C \"$d\" rev-parse HEAD)\" = \"$pin\" ]; then break; fi; echo 'Descarga no confirmada. No se modificaron los datos.'; read -r -p 'Enter para reintentar aquí, q para salir: ' retry || exit 1; [ \"$retry\" != q ] && [ \"$retry\" != Q ] || exit 1; done; if [ ! -e \"$base\" ] && [ ! -L \"$base\" ]; then mv -T -n \"$d\" \"$base\"; if [ ! -e \"$d\" ]; then d=\"$base\"; fi; fi; fi; echo 'Archivos verificados; continuando asistente PET.'; bash \"$d/pet/install.sh\")";copied="Copiar alternativa Wi-Fi"}
            }
            Section("7 · Conectar otro dispositivo"){
                Text("En la misma Wi-Fi utiliza URL https://IP-del-servidor:8866, huella SHA-256 y clave HTTPS. Reserva IP en el router. Prueba sin Cloudflare One y concede Red local en iOS.").font(.subheadline)
            }
            Section("8 · Acceso remoto opcional"){
                Text("Solo para negocios PET con ruta preparada en Central, después de validar la red privada e identidad. Requiere HTTPS local y cloudflared instalado. Requiere ruta autorizada en Central. No compartas tokens. Prueba con Cloudflare One desde datos móviles.").font(.subheadline)
                Button("Copiar configuración remota"){UIPasteboard.general.string="(set -e; umask 077; test -d \"$HOME/.tars-pet\" || { echo 'Completa primero la instalación local.'; exit 1; }; echo 'TARS PET · comprobando archivos de instalación'; command -v git >/dev/null || pkg install git -y; command -v cloudflared >/dev/null || pkg install cloudflared -y; pin=ef5c4cd1bd820ef431f3ca51a499ebd01966217e; base=\"$HOME/TARS-Pet\"; d=; for c in \"$base\" \"$base\"-Resume.* \"$base\"-Update.*; do if [ ! -L \"$c\" ] && [ -d \"$c/.git\" ] && [ \"$(git -C \"$c\" rev-parse HEAD 2>/dev/null)\" = \"$pin\" ] && st=$(git -C \"$c\" status --porcelain --untracked-files=no) && [ -z \"$st\" ] && [ -f \"$c/pet/remote-setup.sh\" ]; then d=\"$c\"; break; fi; done; if [ -z \"$d\" ]; then echo 'Descarga incompleta, modificada o de otra versión. Se conservará y se descargará una copia verificada.'; while true; do d=$(mktemp -d \"$base-Resume.XXXXXX\"); if git clone --branch integration/pet-termux-20261217 --single-branch https://github.com/mateo34x/TarsPOS-Android.git \"$d\" && git -C \"$d\" checkout --detach \"$pin\" && [ \"$(git -C \"$d\" rev-parse HEAD)\" = \"$pin\" ]; then break; fi; echo 'Descarga no confirmada. No se modificaron los datos.'; read -r -p 'Enter para reintentar aquí, q para salir: ' retry || exit 1; [ \"$retry\" != q ] && [ \"$retry\" != Q ] || exit 1; done; if [ ! -e \"$base\" ] && [ ! -L \"$base\" ]; then mv -T -n \"$d\" \"$base\"; if [ ! -e \"$d\" ]; then d=\"$base\"; fi; fi; fi; echo 'Archivos verificados; continuando asistente PET.'; bash \"$d/pet/remote-setup.sh\")";copied="Copiar configuración remota"}
            }
            Section("9 · Diagnóstico"){
                Text("Consulta servicios sin mostrar claves. TLS y túnel pueden no existir aún. Comprueba agenda en modo Pruebas, WhatsApp, servicios, horarios y reinicio físico antes de activar el bot real.").font(.subheadline)
                Button("Copiar diagnóstico"){UIPasteboard.general.string="sv status tars-pet-runtime tars-pet-control tars-pet-tls tars-pet-tunnel tars-pet-central-agent";copied="Copiar diagnóstico"}
            }
            Section("Servidor preparado"){
                Toggle("Servidor y HTTPS local o remoto preparados",isOn:$ready)
            }
            Section("Conectar este iPhone"){
                TextField("URL HTTPS local o móvil",text:$host).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                SecureField("Clave individual",text:$key).textInputAutocapitalization(.never).autocorrectionDisabled()
                TextField("Huella SHA-256",text:$pin).textInputAutocapitalization(.never).autocorrectionDisabled()
                TextField("Certificado PEM verificado (opcional)",text:$certificate,axis:.vertical).textInputAutocapitalization(.never).autocorrectionDisabled()
                Text("Copia la huella directamente del Android. Usa la misma Wi-Fi o activa Cloudflare One si el túnel está autorizado. No se aceptan certificados diferentes.")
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
                Text("Comienza en modo Pruebas. Confirma negocio, agenda, horarios y acceso antes de usar Real. Nunca reutilices la sesión o clave de otro negocio.")
                Text("Se conserva un perfil activo. Completa cualquier operación pendiente antes de cambiar servidor.")
            }
        }.navigationTitle("Instalación TARS PET").navigationBarTitleDisplayMode(.inline)
    }
}
