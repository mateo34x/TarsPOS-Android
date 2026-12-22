import SwiftUI
struct IntelligenceSettingsView:View{
    @EnvironmentObject var pos:POS
    @State private var data:JSON=[:]
    @State private var busy=false
    @State private var notice=""
    @State private var account=""
    @State private var token=""
    @State private var free=false
    @State private var privacy=false
    @State private var configuring=false
    private var secure:Bool{pos.privateCommercial && pos.host.lowercased().hasPrefix("https://")}
    var body:some View{
        ScrollView{VStack(alignment:.leading,spacing:14){
            Panel{VStack(alignment:.leading,spacing:10){
                Label("TARS Intelligence",systemImage:"brain.head.profile").font(.title2.bold())
                Text(data.flag("enabled") ? "IA activa · reglas primero":data.flag("configured") ? "IA desactivada":"Pendiente de configurar").font(.subheadline).foregroundStyle(data.flag("enabled") ? TarsTheme.mint:TarsTheme.muted)
                Text("Motor local primero. La IA solo interpreta consultas ambiguas; nunca confirma pagos, ventas o citas por su cuenta.").font(.caption).foregroundStyle(TarsTheme.muted)
                if !data.flag("configured") || !data.flag("verified"){Text("La activación verifica el proveedor mediante una consulta corta.").font(.caption).foregroundStyle(TarsTheme.muted)}
                if secure && pos.mode != "test"{Button(data.flag("configured") ? "Cambiar credenciales / verificar":"Configurar Cloudflare"){configuring=true}.buttonStyle(.bordered).disabled(busy)}
                else{Text("Conecta mediante HTTPS privado y usa modo real para configurar credenciales.").font(.caption).foregroundStyle(.orange)}
                if data.flag("configured"){Button(data.flag("enabled") ? "Desactivar IA":"Activar IA"){Task{await set(!data.flag("enabled"))}}.buttonStyle(.borderedProminent).disabled(busy || pos.mode=="test")}
            }}
            Panel{VStack(alignment:.leading,spacing:10){
                Label("Agente comercial",systemImage:"shield.checkered").font(.headline)
                let a=data.obj("autonomous")
                let agentMode=(a["mode"] as? String) ?? "legacy"
                let agentActive=(a["active"] as? Bool) == true
                Text(data["autonomous"] == nil ? "Servidor anterior · estado no disponible":agentMode == "synthetic_lab" ? "Laboratorio · sin clientes reales":agentMode == "business_tools" ? agentActive ? "Agente comercial inteligente · activo":"Agente comercial inteligente · disponible pero inactivo":"Motor inteligente no disponible").font(.subheadline.bold())
                Text(agentMode == "business_tools" ? "Interpreta lenguaje natural y elige funciones reales del negocio. El motor local valida datos, precios, pedidos y confirmaciones antes de ejecutar.":agentMode == "synthetic_lab" ? "Entorno aislado para validar decisiones sin afectar conversaciones reales.":"Actualiza el servidor para usar el agente comercial con herramientas verificadas.").font(.caption).foregroundStyle(TarsTheme.muted)
                let t=data.obj("metrics").obj("autonomousTurns")
                let turnMode=(t["mode"] as? String) ?? ""
                if (turnMode == "synthetic_lab" || turnMode == "business_tools") && t.num("turns")>0 {
                    Text("\(turnMode == "business_tools" ? "Atención real":"Laboratorio"): \(t.num("turns")) interacciones · \(t.num("modelCalls")) llamadas IA").font(.caption)
                    Text("Tokens conocidos: \(t.num("knownInputTokens")) entrada / \(t.num("knownOutputTokens")) salida").font(.caption)
                    if t["p95ms"] is NSNumber {Text("Latencia p95: \(t.num("p95ms")) ms").font(.caption)}
                }
            }}
            Panel{VStack(alignment:.leading,spacing:10){
                Text("Presupuesto diario local").font(.headline)
                Text("\(data.num("used")) / \(data.num("limit")) consultas").font(.system(size:32,weight:.bold,design:.rounded)).monospacedDigit()
                ProgressView(value:Double(data.num("used")),total:Double(max(1,data.num("limit")))).tint(TarsTheme.accent)
                Text("Compartido entre PET y POS en este Android. Se reinicia a medianoche UTC (19:00 en Colombia).").font(.caption).foregroundStyle(TarsTheme.muted)
                Text("El límite es una protección local, no el saldo oficial de Cloudflare. Usa el plan gratuito.").font(.caption).foregroundStyle(TarsTheme.muted)
                let m=data.obj("metrics")
                Divider()
                Text("Tokens del negocio · hoy UTC").font(.headline)
                Text("\(m.num("total")) tokens medidos").font(.title2.bold()).monospacedDigit()
                Text("Entrada: \(m.num("input")) · Salida: \(m.num("output")) · Sin medición: \(m.num("unmeasured"))").font(.caption).foregroundStyle(TarsTheme.muted)
                if m["routing"] != nil {
                    let r=m.obj("routing")
                    Divider()
                    Text("Ruta de atención · hoy UTC").font(.headline)
                    Text("Motor local: \(r.num("local")) · IA: \(r.num("ai")) · Por aclarar: \(r.num("clarify"))").font(.subheadline.bold()).monospacedDigit()
                    Text("Decisiones por mensaje; las consultas y tokens reales se muestran arriba. TARS verifica los datos y confirmaciones.").font(.caption).foregroundStyle(TarsTheme.muted)
                }
                if m.num("unassigned")>0{Text("Hay consultas anteriores sin datos de tokens.").font(.caption).foregroundStyle(.orange)}
            }}
            if pos.mode=="test"{Text("En pruebas no se consultará la IA. Actívala en modo real.").font(.caption).foregroundStyle(.orange)}
            if !notice.isEmpty{Text(notice).font(.caption).foregroundStyle(.orange)}
            Button("Actualizar"){Task{await load()}}.disabled(busy)
        }.padding(16)}.background(TarsTheme.bg.ignoresSafeArea()).navigationTitle("Inteligencia artificial").task{await load()}.refreshable{await load()}
        .sheet(isPresented:$configuring,onDismiss:{token="";account="";free=false;privacy=false}){
            NavigationStack{Form{
                Section("Cuenta Cloudflare"){TextField("Account ID",text:$account).textInputAutocapitalization(.never).autocorrectionDisabled();SecureField("API Token Workers AI",text:$token).textInputAutocapitalization(.never).autocorrectionDisabled();Link("Abrir Cloudflare",destination:URL(string:"https://dash.cloudflare.com/")!)}
                Section("Autorización"){Toggle("Confirmo Workers Free sin facturación de IA",isOn:$free);Toggle("Autorizo enviar consultas filtradas a Cloudflare",isOn:$privacy);Text("La clave se almacena solo en el servidor Android. Central recibe únicamente métricas. Una consulta de prueba se contabiliza.").font(.caption)}
                if !notice.isEmpty{Text(notice).foregroundStyle(.orange)}
                Button{Task{await activate()}}label:{if busy{ProgressView()}else{Text("Guardar, probar y activar")}}.disabled(busy || !secure || pos.mode=="test" || !free || !privacy || account.trimmingCharacters(in:.whitespacesAndNewlines).count != 32 || token.count<20)
            }.navigationTitle("Activar Intelligence").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cancelar"){configuring=false}.disabled(busy)}}}.interactiveDismissDisabled(busy)
        }
    }
    private func activate()async{
        guard secure,pos.mode != "test",free,privacy else{return}
        busy=true;defer{busy=false}
        do{data=try await pos.request("intelligence-status",["action":"configure","account":account.trimmingCharacters(in:.whitespacesAndNewlines),"token":token.trimmingCharacters(in:.whitespacesAndNewlines),"freePlanConfirmed":free,"privacyAccepted":privacy]);token="";notice="Cloudflare verificado";configuring=false}catch{notice=error.localizedDescription}
    }
    private func load()async{busy=true;defer{busy=false};do{data=try await pos.request("intelligence-status");notice=""}catch{notice=error.localizedDescription}}
    private func set(_ enabled:Bool)async{busy=true;defer{busy=false};do{data=try await pos.request("intelligence-status",["enabled":enabled]);notice=""}catch{notice=error.localizedDescription}}
}
