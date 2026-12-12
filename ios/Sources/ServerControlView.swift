import SwiftUI
struct ServerControlView:View{
 @EnvironmentObject var pos:POS
 @State private var state:JSON=[:]
 @State private var error=""
 @State private var busy=false
 @State private var selected:String?=nil
 let actions=[("Iniciar","start","play.circle"),("Detener","stop","stop.circle"),("Reiniciar","restart","arrow.clockwise"),("Crear respaldo","backup","externaldrive"),("Activar arranque automático","autoOn","power"),("Desactivar arranque automático","autoOff","power"),("Detectar impresora USB","printer","printer"),("Vincular WhatsApp","pair","link")]
 var body:some View{
  List{
   Section("Estado del servidor"){
    if !error.isEmpty{Text(error).foregroundStyle(.orange)}
    if !state.isEmpty{Label(state.flag("running") ? "En ejecución":"Detenido",systemImage:state.flag("running") ? "checkmark.circle":"stop.circle");LabeledContent("WhatsApp",value:state.str("whatsapp"));LabeledContent("Base de datos",value:state.flag("database") ? "Disponible":"No confirmada");LabeledContent("API",value:state.flag("api") ? "Activa":"No disponible");LabeledContent("Arranque automático",value:state.flag("auto") ? "Sí":"No");let job=state.obj("job");if !job.isEmpty{Text(job.str("action")+" · "+job.str("state"))};let pair=state.obj("pairing");if !pair.isEmpty{Text("Código de vinculación: "+pair.str("code","Esperando")).textSelection(.enabled)}}
    Button("Consultar estado"){Task{await load()}}
   }
   Section("Operaciones"){ForEach(actions.indices,id:\.self){i in Button{selected=actions[i].1}label:{Label(actions[i].0,systemImage:actions[i].2)}.disabled(busy || state.isEmpty || state.obj("job").str("state")=="running")}}
   Section("Registros del supervisor"){ForEach(Array(state.rows("events").enumerated()),id:\.offset){entry in Text(entry.element.str("message")).font(.caption)}}
   Text("El supervisor debe seguir activo en Android y el túnel privado conectado. No se elimina la sesión de WhatsApp.").font(.footnote)
  }.navigationTitle("Control del servidor")
   .confirmationDialog("Confirmar operación",isPresented:Binding(get:{selected != nil},set:{if !$0{selected=nil}})){Button("Continuar"){if let op=selected{selected=nil;Task{await execute(op)}}};Button("Cancelar",role:.cancel){selected=nil}}
   .task{while !Task.isCancelled{await load();try? await Task.sleep(nanoseconds:3_000_000_000)}}
 }
 func load()async{guard !busy else{return};busy=true;defer{busy=false};do{state=try await pos.request("server-control");error=""}catch{self.error=error.localizedDescription;state=[:]}}
 func execute(_ op:String)async{guard !busy else{return};busy=true;do{_ = try await pos.request("server-control",["action":op]);error=""}catch{self.error=error.localizedDescription};busy=false;await load()}
}
struct PrinterModeView:View{
 @EnvironmentObject var pos:POS
 var body:some View{Form{Section("Impresión"){ForEach(["off","manual","automatic"],id:\.self){mode in ConfirmAction(title:mode=="off" ? "Sin impresora":mode=="manual" ? "Impresión manual":"Impresión automática",path:"action",payload:["action":"printerMode","value":mode],message:"No modifica el historial. Revisa cualquier comprobante anterior incierto antes de reemplazarlo.")};Text("Actual: "+pos.dashboard.str("printerMode")).font(.footnote)}}.navigationTitle("Impresora")}
}
