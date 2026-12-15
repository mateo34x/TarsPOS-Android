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
    var body:some View{
        Form{
            Section("1 · Preparar servidor Android"){
                Text("Instala TARS PET en un Android nuevo mediante Termux. Incluye agente 0.0.7-PET; vincula Central y WhatsApp después desde la aplicación.")
                Button("Copiar comando de instalación PET"){UIPasteboard.general.string="pkg install git -y && git clone --branch pet-v001 --single-branch https://github.com/mateo34x/TarsPOS-Android.git ~/TARS-Pet && git -C ~/TARS-Pet checkout --detach 3bc74f4bf76181b56d9a4159a67f70cbc986453d && bash ~/TARS-Pet/pet/install.sh"}
                Text("No ejecutar sobre PET ya instalado. No sustituye POS.").font(.caption)
                Link("Guía de instalación",destination:URL(string:"https://github.com/mateo34x/TarsPOS-Android/blob/pet-v001/pet/README.md")!)
                Toggle("Servidor y ruta privada verificados",isOn:$ready)
            }
            Section("2 · Conexión HTTPS"){
                TextField("https://IP-privada:8866",text:$host).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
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
            Section("3 · Validación"){
                Text("Comienza en modo Pruebas. Confirma negocio, catálogo y acceso antes de usar Real. Nunca reutilices la sesión o clave de otro negocio.")
                Text("Se conserva un perfil activo. Si hay una venta pendiente, resuélvela antes de cambiar servidor.")
            }
        }.navigationTitle("TARS Installer").navigationBarTitleDisplayMode(.inline)
    }
}
