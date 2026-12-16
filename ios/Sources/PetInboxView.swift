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
        switch filter{case "attention":return c.flag("needsAttention");case "unread":return c.num("unread")>0;case "manual":return c.flag("manual");case "booked":return !c.rows("appointments").isEmpty;default:return true}
    }}
    var body:some View{
        NavigationStack{
            ScrollView{VStack(alignment:.leading,spacing:12){
                if !error.isEmpty{Text(error).font(.caption).foregroundStyle(.orange)}
                if selected.isEmpty{listContent}else{threadContent}
            }.padding(16)}.background(TarsTheme.bg.ignoresSafeArea())
            .navigationTitle(selected.isEmpty ? "Inbox":"Conversación")
            .toolbar{ToolbarItem(placement:.cancellationAction){Button(selected.isEmpty ? "Cerrar":"Volver"){if selected.isEmpty{dismiss()}else{selected="";thread=[:];Task{await load()}}}};ToolbarItem(placement:.primaryAction){Button{Task{await load()}}label:{Image(systemName:"arrow.clockwise")}.disabled(busy)}}
            .task(id:query){guard selected.isEmpty else{return};try? await Task.sleep(nanoseconds:300_000_000);guard !Task.isCancelled else{return};await load()}
            .refreshable{await load()}
            .task(id:selected){while !Task.isCancelled{try? await Task.sleep(nanoseconds:5_000_000_000);guard !Task.isCancelled else{return};if !busy && reply.isEmpty{await load()}}}
            .confirmationDialog("Enviar respuesta por WhatsApp",isPresented:$confirm){Button("Enviar"){Task{await mutate(["action":"inboxReply","id":selected,"text":reply,"requestId":UUID().uuidString]);reply=""}};Button("Cancelar",role:.cancel){}}
        }
    }
    private var listContent:some View{
        VStack(alignment:.leading,spacing:12){
            HStack(spacing:10){Image(systemName:"magnifyingglass").foregroundStyle(TarsTheme.muted);TextField("Dueño, mascota, teléfono o ID",text:$query);if !query.isEmpty{Button{query=""}label:{Image(systemName:"xmark.circle.fill")}}}.padding(14).background(TarsTheme.surface,in:RoundedRectangle(cornerRadius:16))
            ScrollView(.horizontal,showsIndicators:false){HStack(spacing:6){inboxChip("Todas","all");inboxChip("Atención","attention");inboxChip("Nuevas","unread");inboxChip("Manual","manual");inboxChip("Citas","booked")}}
            if visible.isEmpty{Text("No hay conversaciones en este filtro").foregroundStyle(TarsTheme.muted)}
            ForEach(Array(visible.enumerated()),id:\.offset){entry in
                let c=entry.element
                Button{selected=c.str("id");thread=[:];Task{await load()}}label:{
                    Panel{HStack(spacing:12){
                        Image(systemName:"bubble.left.and.bubble.right").font(.title2).frame(width:44,height:44).background(TarsTheme.accent.opacity(0.12),in:RoundedRectangle(cornerRadius:12))
                        VStack(alignment:.leading,spacing:5){Text(c.str("name")).font(.headline);Text(c.obj("last").str("text")).font(.subheadline).lineLimit(2).foregroundStyle(TarsTheme.muted);Text(c.flag("needsAttention") ? "Necesita atención personalizada":c.flag("manual") ? "Atención manual":c.str("stage").isEmpty ? "Bot activo":"Flujo de cita en curso").font(.caption).foregroundStyle(c.flag("needsAttention") ? .orange:TarsTheme.accent)}
                        Spacer()
                        if c.num("unread")>0{Text(String(c.num("unread"))).font(.caption.bold()).padding(7).background(TarsTheme.accent.opacity(0.2),in:Capsule())}
                    }}.foregroundStyle(.white)
                }.buttonStyle(.plain)
            }
        }
    }
    private func inboxChip(_ title:String,_ key:String)->some View{Button{filter=key}label:{Text(title).font(.caption.weight(.semibold)).padding(.horizontal,14).frame(minHeight:38).foregroundStyle(filter==key ? TarsTheme.ink:TarsTheme.muted).background(filter==key ? TarsTheme.accent:TarsTheme.surface,in:Capsule())}.buttonStyle(.plain)}
    private var threadContent:some View{
        VStack(alignment:.leading,spacing:12){
            contextCard
            HStack{Button(thread.flag("manual") ? "Reactivar bot":"Atender manualmente"){Task{await mutate(["action":"inboxMode","id":selected,"manual": !thread.flag("manual")])}};Spacer();Button("Marcar leído"){Task{await mutate(["action":"inboxRead","id":selected])}}}.font(.caption)
            ForEach(Array(thread.rows("messages").enumerated()),id:\.offset){entry in
                let m=entry.element,out=m.str("direction")=="out"
                HStack{if out{Spacer(minLength:30)};VStack(alignment:.leading,spacing:5){Text(out ? "TARS PET":"Cliente").font(.caption.bold()).foregroundStyle(TarsTheme.accent);Text(m.str("text")).font(.subheadline)}.padding(12).background(out ? TarsTheme.accent.opacity(0.12):TarsTheme.surface,in:RoundedRectangle(cornerRadius:15));if !out{Spacer(minLength:30)}}
            }
            TextField("Escribir respuesta",text:$reply,axis:.vertical).textFieldStyle(.roundedBorder)
            Button{confirm=true}label:{Label("Enviar por WhatsApp",systemImage:"paperplane")}.buttonStyle(.borderedProminent).disabled(busy || reply.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
        }
    }
    private var contextCard:some View{
        let owner=thread.obj("owner"),session=thread.obj("session")
        return Panel{VStack(alignment:.leading,spacing:8){
            Label("Información del cliente",systemImage:"person.text.rectangle").font(.headline)
            if thread.flag("needsAttention"){Label(thread.str("attentionReason"),systemImage:"exclamationmark.bubble").foregroundStyle(.orange)}
            Text(owner.str("name").isEmpty ? selected:owner.str("name")).font(.title3.bold())
            Text(owner.str("phone")+" · "+owner.str("uid")).font(.caption).foregroundStyle(TarsTheme.muted).textSelection(.enabled)
            if !session.isEmpty{Text("Última sesión: "+session.str("stage")).font(.subheadline.bold());Text([session.str("pet"),session.str("service"),session.str("date"),session.str("hour"),session.str("observations")].filter{ !$0.isEmpty }.joined(separator:" · ")).font(.caption)}
            DisclosureGroup("Mascotas e historial"){ForEach(Array(thread.rows("pets").enumerated()),id:\.offset){e in Text(e.element.str("name")+" · "+e.element.str("breed")).font(.subheadline)};ForEach(Array(thread.rows("appointments").enumerated()),id:\.offset){e in Text(e.element.str("pet")+" · "+e.element.str("service")+" · "+e.element.str("date")+" · "+e.element.str("label")).font(.caption)}}
        }}
    }
    private func load()async{
        guard !busy else{return};busy=true;defer{busy=false}
        let id=selected,search=query
        do{let r=try await pos.request("pet-agenda",id.isEmpty ? ["action":"inbox","query":search]:["action":"inboxThread","id":id]);guard !Task.isCancelled,id==selected,search==query else{return};if id.isEmpty{conversations=r.rows("conversations")}else{thread=r};error=""}catch{self.error=error.localizedDescription}
    }
    private func mutate(_ payload:JSON)async{
        guard !busy else{return};busy=true
        do{_ = try await pos.request("pet-agenda",payload);busy=false;await load()}catch{busy=false;self.error=error.localizedDescription}
    }
}
