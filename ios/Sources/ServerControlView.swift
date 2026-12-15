import SwiftUI

struct ServerControlView: View {
    @EnvironmentObject var pos: POS
    @State private var state: JSON = [:]
    @State private var error = ""
    @State private var reading = false
    @State private var submitting = false
    @State private var selected: String?
    @State private var showingLogs = false
    @State private var printerOnly = false
    @State private var showingPair = false
    @State private var showingCentral = false
    @State private var centralOrigin = ""
    @State private var centralCode = ""
    @State private var pairPhone = "+57 "
    @State private var pairError = ""
    @State private var operationRevision = 0

    private let background = Color(red:21/255,green:22/255,blue:27/255)
    private let cardColor = Color(red:36/255,green:38/255,blue:46/255)
    private let neutral = Color(red:48/255,green:49/255,blue:59/255)
    private let green = Color(red:81/255,green:214/255,blue:138/255)
    private let red = Color(red:251/255,green:171/255,blue:177/255)
    private let light = Color(red:222/255,green:217/255,blue:246/255)
    private let brand = Color(red:176/255,green:156/255,blue:1)
    private var running: Bool { state.flag("running") }
    private var working: Bool { submitting || state.obj("job").str("state")=="running" }
    private var disabled: Bool { state.isEmpty || working }
    private var job: JSON { state.obj("job") }

    var body: some View {
        ScrollView {
            VStack(spacing: 10) {
                statusCard
                if !state.obj("central").isEmpty { centralCard }
                if working { ProgressView("Operación en curso").frame(maxWidth:.infinity,alignment:.leading).padding(8) }
                if job.str("state")=="error" { Text(job.str("message","Operación no confirmada")).foregroundStyle(red) }
                if !error.isEmpty { Text(error).foregroundStyle(red) }
                let code=state.obj("pairing")
                if !code.isEmpty {
                    VStack(alignment:.leading,spacing:12){
                        Text("2 de 2 · Código de vinculación").font(.subheadline.bold()).foregroundStyle(brand)
                        if code.str("code").isEmpty { ProgressView("Generando código…") }
                        else {
                            Text(code.str("code")).font(.system(size:30,weight:.semibold,design:.monospaced)).textSelection(.enabled)
                            Text("Abre WhatsApp → Dispositivos vinculados → Vincular dispositivo → Vincular con número de teléfono. No compartas el código.").font(.footnote).foregroundStyle(.secondary)
                        }
                    }.frame(maxWidth:.infinity,alignment:.leading).padding(16).background(cardColor,in:RoundedRectangle(cornerRadius:16))
                }
                LazyVGrid(columns:[GridItem(.flexible(),spacing:10),GridItem(.flexible())],spacing:10) {
                    tile("Iniciar","play.circle",Color(red:23/255,green:57/255,blue:40/255),green,disabled:disabled||running){selected="start"}
                    tile("Detener","stop",Color(red:64/255,green:39/255,blue:44/255),red,disabled:disabled || !running){selected="stop"}
                    tile("Reiniciar","arrow.clockwise",Color(red:37/255,green:54/255,blue:74/255),Color(red:165/255,green:206/255,blue:248/255),disabled:disabled || !running){selected="restart"}
                    tile("Consultar estado","waveform.path",neutral,light,disabled:reading){Task{await load()}}
                    tile("Crear respaldo","externaldrive.badge.plus",neutral,light,disabled:disabled){selected="backup"}
                    tile("Ver registros","terminal",neutral,light,disabled:false){printerOnly=false;showingLogs=true}
                    tile("Vincular WhatsApp","link",neutral,light,disabled:disabled||state.flag("linked")){pairPhone="+57 ";pairError="";showingPair=true}
                    tile("Comprobar impresora","printer",neutral,light,disabled:disabled){selected="printer"}
                }
                Button { selected="printerTest" } label: {
                    Label("Imprimir prueba USB",systemImage:"printer").frame(maxWidth:.infinity,alignment:.leading).padding(14)
                        .background(cardColor,in:RoundedRectangle(cornerRadius:16))
                }.buttonStyle(.plain).disabled(disabled || !running)
                Button { printerOnly=true;showingLogs=true } label: { Label("Registro de impresiones",systemImage:"list.bullet.rectangle").frame(maxWidth:.infinity,alignment:.leading).padding(14).background(cardColor,in:RoundedRectangle(cornerRadius:16)) }.buttonStyle(.plain)
                if state.flag("printerPaused"){Text("Impresión suspendida · revisa el papel antes de una prueba USB.").font(.footnote).foregroundStyle(red)}
                VStack(alignment:.leading,spacing:4) {
                    Toggle(isOn:Binding(get:{state.flag("auto")},set:{ value in Task{await execute(value ? "autoOn":"autoOff")} })) {
                        Label("Arranque automático",systemImage:"iphone").font(.headline)
                    }.tint(green).disabled(disabled)
                    Text("Inicia los servicios al encender Android con Termux:Boot.").font(.footnote).foregroundStyle(.secondary)
                }.padding(14).background(cardColor,in:RoundedRectangle(cornerRadius:16))
            }.padding(16)
        }
        .background(background.ignoresSafeArea())
        .navigationTitle("Control del servidor")
        .navigationBarTitleDisplayMode(.inline)
        .navigationDestination(isPresented:$showingLogs){
            List {
                let entries=Array(state.rows(printerOnly ? "printerEvents":"events").reversed())
                if entries.isEmpty { Text("Sin registros disponibles") }
                ForEach(Array(entries.enumerated()),id:\.offset) { entry in
                    VStack(alignment:.leading){
                        Text(entry.element.str("message"))
                        if let at=entry.element["at"] as? Double { Text(Date(timeIntervalSince1970:at/1000),format:.dateTime.day().month().hour().minute()).font(.caption).foregroundStyle(.secondary) }
                    }
                }
            }.navigationTitle(printerOnly ? "Registro de impresiones":"Registros del supervisor").task{await load()}.refreshable{await load()}
        }
        .sheet(isPresented:$showingPair){pairForm}
        .sheet(isPresented:$showingCentral,onDismiss:{centralCode=""}){centralForm}
        .confirmationDialog(selected=="printerTest" ? "Imprimir comprobante de prueba" : "Confirmar operación del servidor",
                            isPresented:Binding(get:{selected != nil},set:{if !$0{selected=nil}})){
            Button("Continuar"){if let op=selected{selected=nil;Task{await execute(op)}}}
            Button("Cancelar",role:.cancel){selected=nil}
        }
        .task {
            while !Task.isCancelled {
                await load()
                do{try await Task.sleep(nanoseconds:3_000_000_000)}catch{return}
            }
        }
    }

    private var centralCard: some View {
        let c=state.obj("central")
        return VStack(alignment:.leading,spacing:10){
            Label(c.flag("linked") ? "Central · Vinculado":"Central · Sin vincular",systemImage:"link.circle").font(.headline)
            Button(c.flag("linked") ? "Verificar / recuperar agente":"Vincular con Central"){
                if c.flag("linked"){Task{await execute("centralRepair")}}else{centralOrigin="https://tarspos-android.mateo15rg.workers.dev";centralCode="";showingCentral=true}
            }.disabled(disabled || !c.flag("available")).tint(brand)
        }.frame(maxWidth:.infinity,alignment:.leading).padding(16).background(cardColor,in:RoundedRectangle(cornerRadius:16))
    }

    private var centralForm: some View {
        NavigationStack {
            Form {
                Section("Activación POS"){
                    Text(centralOrigin).font(.footnote).textSelection(.enabled)
                    SecureField("Código de 64 caracteres",text:$centralCode).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Button("Vincular"){
                        let origin=centralOrigin.trimmingCharacters(in:.whitespacesAndNewlines), code=centralCode.trimmingCharacters(in:.whitespacesAndNewlines)
                        showingCentral=false;centralCode=""
                        Task{await execute("centralEnroll",extra:["origin":origin,"code":code])}
                    }.disabled(working || !centralOrigin.hasPrefix("https://") || centralCode.trimmingCharacters(in:.whitespacesAndNewlines).range(of:"^[a-f0-9]{64}$",options:.regularExpression)==nil)
                }
                Text("Usa un código generado para TARS POS. El permiso de reinicio remoto permanece desactivado por defecto.").font(.footnote)
            }.navigationTitle("Vincular TARS POS").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cancelar"){showingCentral=false}}}
        }.preferredColorScheme(.dark)
    }

    private var pairForm: some View {
        NavigationStack {
            ScrollView{
                VStack(alignment:.leading,spacing:18){
                    Image(systemName:"link.circle.fill").font(.system(size:42)).foregroundStyle(brand)
                    Text("1 de 2 · Número de WhatsApp").font(.subheadline.bold()).foregroundStyle(brand)
                    Text("Introduce el número de la cuenta con su prefijo internacional. El servidor se reiniciará al finalizar el intento.").foregroundStyle(.secondary)
                    TextField("+57 300 123 4567",text:$pairPhone).keyboardType(.phonePad)
                        .textContentType(.telephoneNumber).padding(14).background(cardColor,in:RoundedRectangle(cornerRadius:14))
                    if !pairError.isEmpty {Text(pairError).font(.footnote).foregroundStyle(red)}
                    Button {
                        let cleaned=pairPhone.trimmingCharacters(in:.whitespacesAndNewlines)
                            .replacingOccurrences(of:"[\\s()-]",with:"",options:.regularExpression)
                            .replacingOccurrences(of:"^\\+",with:"",options:.regularExpression)
                        guard cleaned.range(of:"^[1-9][0-9]{7,14}$",options:.regularExpression) != nil else {pairError="Número internacional de 8 a 15 dígitos.";return}
                        showingPair=false;pairPhone="+57 ";Task{await execute("pair",phone:cleaned)}
                    }label:{
                        Label("Generar código",systemImage:"arrow.right.circle.fill").font(.headline)
                            .frame(maxWidth:.infinity).padding(14).foregroundStyle(Color.black).background(brand,in:RoundedRectangle(cornerRadius:14))
                    }.buttonStyle(.plain)
                }.padding(22)
            }.background(background.ignoresSafeArea()).navigationTitle("Vincular WhatsApp").navigationBarTitleDisplayMode(.inline)
                .toolbar{ToolbarItem(placement:.cancellationAction){Button("Cancelar"){showingPair=false}.foregroundStyle(brand)}}
        }.preferredColorScheme(.dark)
    }

    private var statusCard: some View {
        VStack(alignment:.leading,spacing:9) {
            Text("Estado del servidor").font(.subheadline).foregroundStyle(.secondary)
            let service=state.str("serverState",state.isEmpty ? "" : running ? "running":"stopped")
            Label(running ? "En ejecución" : service=="stopped" ? "Detenido" : reading && error.isEmpty ? "Consultando…" : "No disponible",
                  systemImage:running ? "checkmark.circle" : "stop.circle")
                .font(.title2.bold()).foregroundStyle(running ? green:red).accessibilityAddTraits(.isHeader)
            Divider().padding(.vertical,7)
            if !state.isEmpty {
                let usb=state.obj("printer")
                indicator("WhatsApp",["receiving","connected_unverified"].contains(state.str("whatsapp")),"conectado","desconectado")
                if !state.str("linkedPhone").isEmpty {Text("Número vinculado: "+state.str("linkedPhone")).font(.footnote).foregroundStyle(.secondary)}
                indicator("Base de datos",state.flag("database"),"disponible","no disponible")
                indicator("Servidor API",state.flag("api"),"activo","no disponible")
                indicator("Impresora",usb.flag("detected"),"USB detectada","por comprobar")
                if !usb.isEmpty {
                    let permission=usb.str("permission")
                    let print=usb.str("lastPrint")
                    Text((permission=="granted" ? "Permiso concedido" : permission=="denied" ? "Permiso sin confirmar":"Permiso por verificar") +
                         (print=="sent" ? " · Prueba enviada" : print=="uncertain" ? " · Prueba no confirmada":""))
                        .font(.footnote).foregroundStyle(.secondary)
                }
            }
        }.frame(maxWidth:.infinity,alignment:.leading).padding(16)
            .background(cardColor,in:RoundedRectangle(cornerRadius:16))
    }

    private func indicator(_ name: String,_ available: Bool,_ yes: String,_ no: String) -> some View {
        HStack(spacing:9) {
            Image(systemName:available ? "checkmark.circle" : "minus.circle")
                .foregroundStyle(available ? green:Color.secondary).accessibilityHidden(true)
            Text(name+" "+(available ? yes:no)).font(.body.weight(.medium))
        }
    }

    private func tile(_ title: String,_ icon: String,_ background: Color,_ tint: Color,disabled: Bool,action: @escaping ()->Void) -> some View {
        Button(action:action) {
            VStack(spacing:9) {
                Image(systemName:icon).font(.title2.weight(.semibold)).accessibilityHidden(true)
                Text(title).font(.headline).multilineTextAlignment(.center).fixedSize(horizontal:false,vertical:true)
            }.padding(8).frame(maxWidth:.infinity,minHeight:110)
                .foregroundStyle(tint).background(background,in:RoundedRectangle(cornerRadius:16))
        }.buttonStyle(.plain).disabled(disabled).opacity(disabled ? 0.64:1)
    }

    private func load() async {
        guard !reading,!submitting else{return}
        reading=true
        let revision=operationRevision
        defer{reading=false}
        do{
            let snapshot=try await pos.request("server-control")
            if revision==operationRevision && !submitting {state=snapshot;error=""}
        }catch{if revision==operationRevision && !Task.isCancelled && !submitting {self.error=error.localizedDescription;state=[:]}}
    }

    private func execute(_ op: String,phone:String?=nil,extra:JSON=[:]) async {
        guard !working else{return}
        submitting=true
        operationRevision+=1
        do{var payload:JSON=extra;payload["action"]=op;if let phone{payload["phone"]=phone};let response=try await pos.request("server-control",payload);state["job"]=response.obj("job");error=""}
        catch{self.error=error.localizedDescription}
        submitting=false
        if error.isEmpty { await load() }
    }
}

struct PrinterModeView:View{
 @EnvironmentObject var pos:POS
 var body:some View{Form{Section("Impresión"){ForEach(["off","manual","automatic"],id:\.self){mode in ConfirmAction(title:mode=="off" ? "Sin impresora":mode=="manual" ? "Impresión manual":"Impresión automática",path:"action",payload:["action":"printerMode","value":mode],message:"No modifica el historial. Revisa cualquier comprobante anterior incierto antes de reemplazarlo.")};Text("Actual: "+pos.dashboard.str("printerMode")).font(.footnote)}}.navigationTitle("Impresora")}
}
