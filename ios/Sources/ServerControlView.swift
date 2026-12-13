import SwiftUI

struct ServerControlView: View {
    @EnvironmentObject var pos: POS
    @State private var state: JSON = [:]
    @State private var error = ""
    @State private var busy = false
    @State private var selected: String?

    private var running: Bool { state.flag("running") }
    private var working: Bool { state.obj("job").str("state") == "running" }
    private let columns = [GridItem(.adaptive(minimum: 120),spacing: 10)]

    var body: some View {
        ScrollView {
            VStack(spacing: 14) {
                Panel {
                    VStack(alignment: .leading,spacing: 12) {
                        Label(state.isEmpty ? (error.isEmpty ? "Consultando supervisor" : "No disponible") : running ? "En ejecución" : "Detenido",
                              systemImage:running ? "checkmark.circle.fill" : "stop.circle")
                            .font(.title2.bold()).foregroundStyle(running ? TarsTheme.mint : Color.primary)
                            .accessibilityAddTraits(.isHeader)
                        LazyVGrid(columns:columns,alignment:.leading) {
                            metric("WhatsApp",connectedWhatsApp,"bubble.left.and.bubble.right")
                            metric("API",state.flag("api"),"network")
                            metric("Base de datos",state.flag("database"),"externaldrive")
                            metric("Arranque",state.flag("auto"),"power")
                        }
                    }
                }
                if !error.isEmpty { Text(error).foregroundStyle(.orange).frame(maxWidth:.infinity,alignment:.leading) }
                if working { ProgressView("Operación en curso") }
                Panel {
                    VStack(alignment: .leading,spacing: 10) {
                        Text("Servicio POS").font(.headline).accessibilityAddTraits(.isHeader)
                        LazyVGrid(columns:columns) {
                            action("Iniciar","start","play.fill",unavailable:running)
                            action("Detener","stop","stop.fill",unavailable:!running)
                            action("Reiniciar","restart","arrow.clockwise",unavailable:!running)
                        }
                    }
                }
                Panel {
                    VStack(alignment:.leading,spacing:10) {
                        Text("Mantenimiento").font(.headline).accessibilityAddTraits(.isHeader)
                        LazyVGrid(columns:columns) {
                            action("Respaldar","backup","externaldrive")
                            action("Detectar USB","printer","printer")
                            action(state.flag("auto") ? "Desactivar arranque" : "Activar arranque",state.flag("auto") ? "autoOff" : "autoOn","power")
                            action("Vincular WhatsApp","pair","link",unavailable:state.flag("linked"))
                        }
                        let pairing = state.obj("pairing")
                        if !pairing.isEmpty {
                            LabeledContent("Código de vinculación",value:pairing.str("code").isEmpty ? "Esperando…" : pairing.str("code"))
                                .textSelection(.enabled)
                        }
                    }
                }
                Panel {
                    VStack(alignment:.leading,spacing:9) {
                        Text("Actividad reciente").font(.headline).accessibilityAddTraits(.isHeader)
                        let entries=Array(state.rows("events").suffix(8).reversed())
                        if entries.isEmpty { Text("Sin actividad registrada").foregroundStyle(TarsTheme.muted) }
                        ForEach(Array(entries.enumerated()),id:\.offset) { entry in
                            Text(entry.element.str("message")).font(.subheadline)
                        }
                    }.frame(maxWidth:.infinity,alignment:.leading)
                }
                Button("Actualizar estado") { Task { await load() } }.disabled(busy)
            }.padding(16)
        }
        .background(TarsTheme.bg.ignoresSafeArea())
        .navigationTitle("Control del servidor")
        .navigationBarTitleDisplayMode(.inline)
        .confirmationDialog("Confirmar operación del servidor",isPresented:Binding(get:{selected != nil},set:{if !$0{selected=nil}})){
            Button("Continuar"){if let op=selected{selected=nil;Task{await execute(op)}}}
            Button("Cancelar",role:.cancel){selected=nil}
        }
        .task {
            while !Task.isCancelled {
                await load()
                do { try await Task.sleep(nanoseconds:3_000_000_000) } catch { return }
            }
        }
    }

    private var connectedWhatsApp: Bool {
        ["receiving","connected_unverified"].contains(state.str("whatsapp"))
    }
    private func metric(_ title: String,_ available: Bool,_ icon: String) -> some View {
        VStack(alignment:.leading,spacing:4) {
            Label(title,systemImage:icon).font(.caption).foregroundStyle(TarsTheme.muted)
            Text(state.isEmpty ? "Sin confirmar" : available ? "Disponible" : "Inactivo")
                .font(.subheadline.weight(.semibold))
        }.padding(8).frame(maxWidth:.infinity,alignment:.leading)
    }
    private func action(_ title: String,_ command: String,_ icon: String,unavailable: Bool = false) -> some View {
        Button { selected=command } label: {
            Label(title,systemImage:icon).frame(maxWidth:.infinity,minHeight:38)
        }.buttonStyle(.bordered).disabled(busy||working||state.isEmpty||unavailable)
    }
    private func load() async {
        guard !busy else { return }
        busy=true
        defer { busy=false }
        do { state=try await pos.request("server-control");error="" }
        catch { if !Task.isCancelled { self.error=error.localizedDescription;state=[:] } }
    }
    private func execute(_ op: String) async {
        guard !busy else { return }
        busy=true
        do { _ = try await pos.request("server-control",["action":op]);error="";busy=false;await load() }
        catch { busy=false;self.error=error.localizedDescription }
    }
}

struct PrinterModeView:View{
 @EnvironmentObject var pos:POS
 var body:some View{Form{Section("Impresión"){ForEach(["off","manual","automatic"],id:\.self){mode in ConfirmAction(title:mode=="off" ? "Sin impresora":mode=="manual" ? "Impresión manual":"Impresión automática",path:"action",payload:["action":"printerMode","value":mode],message:"No modifica el historial. Revisa cualquier comprobante anterior incierto antes de reemplazarlo.")};Text("Actual: "+pos.dashboard.str("printerMode")).font(.footnote)}}.navigationTitle("Impresora")}
}
