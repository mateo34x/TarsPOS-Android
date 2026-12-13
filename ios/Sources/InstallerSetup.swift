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
                Text("En el Android nuevo, usa TARS POS Installer en Termux: el comando único de instalación (all). Configura Cloudflare Private y genera una clave individual durante el asistente.")
                Link("Guía de instalación",destination:URL(string:"https://github.com/mateo34x/TarsPOS-Android/blob/installer-v100/server/installer/README.md")!)
                Toggle("Servidor y ruta privada verificados",isOn:$ready)
            }
            Section("2 · Conexión HTTPS"){
                TextField("https://IP-privada:8766",text:$host).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
                SecureField("Clave individual",text:$key).textInputAutocapitalization(.never).autocorrectionDisabled()
                TextField("Huella SHA-256",text:$pin).textInputAutocapitalization(.never).autocorrectionDisabled()
                TextField("Certificado PEM verificado (opcional)",text:$certificate,axis:.vertical).textInputAutocapitalization(.never).autocorrectionDisabled()
                Text("Copia la huella directamente del Android. Activa Cloudflare One del negocio. No se aceptan certificados diferentes.")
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
