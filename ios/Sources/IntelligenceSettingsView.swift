import SwiftUI
struct IntelligenceSettingsView:View{
    @EnvironmentObject var pos:POS
    @State private var data:JSON=[:]
    @State private var busy=false
    @State private var notice=""
    var body:some View{
        ScrollView{VStack(alignment:.leading,spacing:14){
            Panel{VStack(alignment:.leading,spacing:10){
                Label("TARS Intelligence",systemImage:"brain.head.profile").font(.title2.bold())
                Text(data.flag("enabled") ? "IA activa · reglas primero":data.flag("configured") ? "IA desactivada":"Pendiente de configurar en Termux").font(.subheadline).foregroundStyle(data.flag("enabled") ? TarsTheme.mint:TarsTheme.muted)
                Text("Solo interpreta consultas que el bot no reconoce. Nunca confirma pagos, ventas o citas por su cuenta.").font(.caption).foregroundStyle(TarsTheme.muted)
                if data.flag("configured"){Button(data.flag("enabled") ? "Desactivar IA":"Activar IA"){Task{await set(!data.flag("enabled"))}}.buttonStyle(.borderedProminent).disabled(busy || pos.mode=="test")}
            }}
            Panel{VStack(alignment:.leading,spacing:10){
                Text("Presupuesto diario local").font(.headline)
                Text("\(data.num("used")) / \(data.num("limit")) consultas").font(.system(size:32,weight:.bold,design:.rounded)).monospacedDigit()
                ProgressView(value:Double(data.num("used")),total:Double(max(1,data.num("limit")))).tint(TarsTheme.accent)
                Text("Compartido entre PET y POS en este Android. Se reinicia a medianoche UTC (19:00 en Colombia).").font(.caption).foregroundStyle(TarsTheme.muted)
                Text("El límite es una protección local, no el saldo oficial de Cloudflare. Usa el plan gratuito.").font(.caption).foregroundStyle(TarsTheme.muted)
            }}
            if pos.mode=="test"{Text("En pruebas no se consultará la IA. Actívala en modo real.").font(.caption).foregroundStyle(.orange)}
            if !notice.isEmpty{Text(notice).font(.caption).foregroundStyle(.orange)}
            Button("Actualizar"){Task{await load()}}.disabled(busy)
        }.padding(16)}.background(TarsTheme.bg.ignoresSafeArea()).navigationTitle("Inteligencia artificial").task{await load()}.refreshable{await load()}
    }
    private func load()async{busy=true;defer{busy=false};do{data=try await pos.request("intelligence-status");notice=""}catch{notice=error.localizedDescription}}
    private func set(_ enabled:Bool)async{busy=true;defer{busy=false};do{data=try await pos.request("intelligence-status",["enabled":enabled]);notice=""}catch{notice=error.localizedDescription}}
}
