import SwiftUI

struct PetInboxView:View {
    @EnvironmentObject var pos:POS
    @Environment(\.dismiss) private var dismiss
    @State private var conversations:[JSON]=[]
    @State private var thread:JSON=[:]
    @State private var selected=""
    @State private var query=""
    @State private var filter="all"
    @State private var reply=""
    @State private var error=""
    @State private var busy=false
    @State private var confirm=false
    private var visible:[JSON]{conversations.filter{c in
        switch filter{case "unread":return c.num("unread")>0;case "manual":return c.flag("manual");case "booked":return !c.rows("appointments").isEmpty;default:return true}
    }}
    var body:some View{
        NavigationStack{
            ScrollView{VStack(alignment:.leading,spacing:12){
                if !error.isEmpty{Text(error).font(.caption).foregroundStyle(.orange)}
                if selected.isEmpty{listContent}else{threadContent}
            }.padding(16)}.background(TarsTheme.bg.ignoresSafeArea())
            .navigationTitle(selected.isEmpty ? "Inbox":"Conversación")
            .toolbar{ToolbarItem(placement:.cancellationAction){Button(selected.isEmpty ? "Cerrar":"Volver"){if selected.isEmpty{dismiss()}else{selected="";thread=[:];Task{await load()}}}};ToolbarItem(placement:.primaryAction){Button{Task{await load()}}label:{Image(systemName:"arrow.clockwise")}.disabled(busy)}}
            .task{await load()}
            .refreshable{await load()}
            .confirmationDialog("Enviar respuesta por WhatsApp",isPresented:$confirm){Button("Enviar"){Task{await mutate(["action":"inboxReply","id":selected,"text":reply,"requestId":UUID().uuidString]);reply=""}};Button("Cancelar",role:.cancel){}}
        }
    }
    private var listContent:some View{
        VStack(alignment:.leading,spacing:12){
            TextField("Buscar dueño, mascota o teléfono",text:$query).textFieldStyle(.roundedBorder).onSubmit{Task{await load()}}
            Picker("Filtro",selection:$filter){Text("Todas").tag("all");Text("Nuevas").tag("unread");Text("Manual").tag("manual");Text("Citas").tag("booked")}.pickerStyle(.segmented)
            if visible.isEmpty{Text("No hay conversaciones en este filtro").foregroundStyle(TarsTheme.muted)}
            ForEach(Array(visible.enumerated()),id:\.offset){entry in
                let c=entry.element
                Button{selected=c.str("id");thread=[:];Task{await load()}}label:{
                    Panel{HStack(spacing:12){
                        Image(systemName:"bubble.left.and.bubble.right").font(.title2).frame(width:44,height:44).background(TarsTheme.accent.opacity(0.12),in:RoundedRectangle(cornerRadius:12))
                        VStack(alignment:.leading,spacing:5){Text(c.str("name")).font(.headline);Text(c.obj("last").str("text")).font(.subheadline).lineLimit(2).foregroundStyle(TarsTheme.muted);Text(c.flag("manual") ? "Atención manual":c.str("stage").isEmpty ? "Bot activo":"Flujo de cita en curso").font(.caption).foregroundStyle(TarsTheme.accent)}
                        Spacer()
                        if c.num("unread")>0{Text(String(c.num("unread"))).font(.caption.bold()).padding(7).background(TarsTheme.accent.opacity(0.2),in:Capsule())}
                    }}.foregroundStyle(.white)
                }.buttonStyle(.plain)
            }
        }
    }
    private var threadContent:some View{
        VStack(alignment:.leading,spacing:12){
            HStack{Button(thread.flag("manual") ? "Reactivar bot":"Atender manualmente"){Task{await mutate(["action":"inboxMode","id":selected,"manual": !thread.flag("manual")])}};Spacer();Button("Marcar leído"){Task{await mutate(["action":"inboxRead","id":selected])}}}.font(.caption)
            ForEach(Array(thread.rows("messages").enumerated()),id:\.offset){entry in
                let m=entry.element,out=m.str("direction")=="out"
                HStack{if out{Spacer(minLength:30)};VStack(alignment:.leading,spacing:5){Text(out ? "TARS PET":"Cliente").font(.caption.bold()).foregroundStyle(TarsTheme.accent);Text(m.str("text")).font(.subheadline)}.padding(12).background(out ? TarsTheme.accent.opacity(0.12):TarsTheme.surface,in:RoundedRectangle(cornerRadius:15));if !out{Spacer(minLength:30)}}
            }
            TextField("Escribir respuesta",text:$reply,axis:.vertical).textFieldStyle(.roundedBorder)
            Button{confirm=true}label:{Label("Enviar por WhatsApp",systemImage:"paperplane")}.buttonStyle(.borderedProminent).disabled(busy || reply.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
        }
    }
    private func load()async{
        guard !busy else{return};busy=true;defer{busy=false}
        let id=selected
        do{let r=try await pos.request("pet-agenda",id.isEmpty ? ["action":"inbox","query":query]:["action":"inboxThread","id":id]);guard id==selected else{return};if id.isEmpty{conversations=r.rows("conversations")}else{thread=r};error=""}catch{self.error=error.localizedDescription}
    }
    private func mutate(_ payload:JSON)async{
        guard !busy else{return};busy=true
        do{_ = try await pos.request("pet-agenda",payload);busy=false;await load()}catch{busy=false;self.error=error.localizedDescription}
    }
}
