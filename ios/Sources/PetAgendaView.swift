import SwiftUI
import UIKit

struct PetAgendaView: View {
    @EnvironmentObject var pos:POS
    @State private var date=Date()
    @State private var filter="all"
    @State private var snapshot:JSON=[:]
    @State private var error=""
    @State private var loading=false
    @State private var quoteID:String?
    @State private var price=""
    @State private var duration=""
    @State private var photo:UIImage?
    @State private var showPhoto=false
    @State private var showSettings=false
    @State private var pendingAction:JSON?
    @State private var confirm=false
    private let filters=[("all","Todas"),("review","Por valorar"),("quoted","Por aceptar"),("confirmed","Confirmadas"),("in_service","En servicio"),("completed","Finalizadas"),("cancelled","Canceladas"),("expired","Vencidas")]
    private var zone:TimeZone{TimeZone(identifier:"America/Bogota") ?? .current}
    private var key:String{let f=DateFormatter();f.locale=Locale(identifier:"en_US_POSIX");f.timeZone=zone;f.dateFormat="yyyy-MM-dd";return f.string(from:date)}
    var body:some View{
        ScrollView{
            VStack(alignment:.leading,spacing:14){
                PageHeader(title:"TARS Pet",subtitle:"Agenda de peluquería canina · "+(pos.mode=="test" ? "Pruebas":"Real"))
                if !pos.connected{EmptyPanel(icon:"wifi.slash",title:"Sin conexión",message:"Conecta un servidor TARS Pet desde Ajustes. No uses un servidor POS de producción.")}
                else{
                    Panel{
                        VStack(alignment:.leading,spacing:12){
                            DatePicker("Fecha",selection:$date,displayedComponents:.date).environment(\.timeZone,zone)
                            HStack{
                                Button("Hoy"){date=Date()}
                                Spacer()
                                Button("Día siguiente"){var cal=Calendar(identifier:.gregorian);cal.timeZone=zone;date=cal.date(byAdding:.day,value:1,to:date) ?? date}
                            }.font(.subheadline.bold())
                            Picker("Estado",selection:$filter){ForEach(filters,id:\.0){item in Text(item.1).tag(item.0)}}
                        }
                    }
                    let counts=snapshot.obj("counts")
                    HStack(spacing:8){metric("Citas",snapshot.num("total"));metric("Por valorar",counts.num("review"));metric("Confirmadas",counts.num("confirmed"))}
                    Button{showSettings=true}label:{Label("Horarios y bot",systemImage:"calendar.badge.clock").frame(maxWidth:.infinity,alignment:.leading).padding(12).background(TarsTheme.surface,in:RoundedRectangle(cornerRadius:14))}
                    .buttonStyle(.plain).disabled(snapshot.obj("settings").isEmpty)
                    if !error.isEmpty{Text(error).font(.footnote).foregroundStyle(.orange)}
                    if loading&&snapshot.isEmpty{ProgressView()}
                    else if snapshot.rows("appointments").isEmpty{EmptyPanel(icon:"calendar",title:"Sin citas",message:"No hay citas para la fecha y el filtro seleccionados.")}
                    ForEach(snapshot.rows("appointments").indices,id:\.self){i in appointment(snapshot.rows("appointments")[i])}
                }
            }.padding(16)
        }.background(TarsTheme.bg.ignoresSafeArea())
        .navigationTitle("Agenda").navigationBarTitleDisplayMode(.inline)
        .refreshable{await load()}
        .task(id:"\(key)-\(filter)-\(pos.configurationID)-\(pos.mode)-\(pos.connected)"){
            snapshot=[:]
            while !Task.isCancelled&&pos.connected{
                await load()
                do{try await Task.sleep(nanoseconds:5_000_000_000)}catch{return}
            }
        }
        .sheet(isPresented:$showPhoto){NavigationStack{ScrollView{if let photo{Image(uiImage:photo).resizable().scaledToFit().padding()}}.navigationTitle("Foto de la mascota").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cerrar"){showPhoto=false}}}}}
        .sheet(isPresented:Binding(get:{quoteID != nil},set:{if !$0{quoteID=nil}})){
            NavigationStack{Form{
                Section("Valoración"){Text("Comprueba foto, tamaño, estado del pelo y corte. El cliente debe aceptar el precio.");TextField("Precio COP",text:$price).keyboardType(.numberPad);TextField("Duración en minutos",text:$duration).keyboardType(.numberPad)}
                Button("Enviar cotización"){guard let id=quoteID,let p=Int(price),let d=Int(duration),p>=0,p<=10000000,(15...360).contains(d) else{error="Precio o duración inválidos";return};quoteID=nil;Task{await mutate(["action":"quote","id":id,"price":p,"minutes":d])}}
            }.navigationTitle("Cotizar cita").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cancelar"){quoteID=nil}}}}
        }
        .sheet(isPresented:$showSettings){PetHoursView(settings:snapshot.obj("settings")){updated in showSettings=false;Task{await mutate(["action":"settings","settings":updated])}}}
        .confirmationDialog("Confirmar operación",isPresented:$confirm){Button("Continuar"){if let pendingAction{Task{await mutate(pendingAction)}}};Button("Cancelar",role:.cancel){pendingAction=nil}}
    }
    private func metric(_ name:String,_ count:Int)->some View{VStack(alignment:.leading,spacing:5){Text(String(count)).font(.title2.bold());Text(name).font(.caption).foregroundStyle(TarsTheme.muted)}.frame(maxWidth:.infinity,alignment:.leading).padding(13).background(TarsTheme.surface,in:RoundedRectangle(cornerRadius:15))}
    private func appointment(_ a:JSON)->some View{
        Panel{
            VStack(alignment:.leading,spacing:9){
                HStack{Text(a.str("hour")+" – "+a.str("endHour")).font(.subheadline.bold());Spacer();TagPill(text:a.str("label"),color:a.str("status")=="confirmed" ? TarsTheme.mint:TarsTheme.accent)}
                Text(a.str("pet")+" · "+a.str("service")).font(.title3.bold())
                Text(a.str("owner")+" · +"+a.str("phone")).font(.subheadline).foregroundStyle(TarsTheme.muted)
                Text("Tamaño: "+a.str("size"));Text("Observaciones: "+a.str("observations"))
                Text(a["price"] is NSNull ? "Precio pendiente":"Precio: $\(a.num("price")) COP").foregroundStyle(TarsTheme.accent).font(.headline)
                ForEach(a.rows("notifications").indices,id:\.self){i in let n=a.rows("notifications")[i];Text(n.str("type")+" · "+n.str("state")).font(.caption).foregroundStyle(TarsTheme.muted)}
                if a.flag("hasPhoto"){Button("Ver foto"){Task{await loadPhoto(a.str("id"))}}}
                if a.str("status")=="review"{Button("Valorar y cotizar"){price="";duration=String(a.num("minutes"));quoteID=a.str("id")}}
                if a.str("status")=="confirmed"{Button("Iniciar servicio"){ask(["action":"state","id":a.str("id"),"status":"in_service"])}}
                if a.str("status")=="in_service"{Button("Finalizar servicio"){ask(["action":"state","id":a.str("id"),"status":"completed"])}}
                if ["review","quoted","confirmed"].contains(a.str("status")){Button("Cancelar cita",role:.destructive){ask(["action":"cancel","id":a.str("id")])}}
            }.disabled(loading)
        }
    }
    private func ask(_ action:JSON){pendingAction=action;confirm=true}
    private func load()async{
        guard !loading,pos.connected else{return}
        loading=true;defer{loading=false};let day=key,selected=filter,mode=pos.mode,configuration=pos.configurationID
        do{let value=try await pos.request("pet-agenda",["action":"list","date":day,"filter":selected]);if !Task.isCancelled&&day==key&&selected==filter&&mode==pos.mode&&configuration==pos.configurationID{snapshot=value;error=""}}
        catch{if !Task.isCancelled{self.error=error.localizedDescription}}
    }
    private func mutate(_ payload:JSON)async{
        guard !loading else{error="Espera la consulta actual y vuelve a intentar.";return}
        loading=true
        do{_=try await pos.request("pet-agenda",payload);error=""}
        catch{self.error=error.localizedDescription}
        loading=false;await load()
    }
    private func loadPhoto(_ id:String)async{
        guard !loading else{return};loading=true;defer{loading=false}
        do{let result=try await pos.request("pet-agenda",["action":"photo","id":id]);guard let bytes=Data(base64Encoded:result.str("image")),let image=UIImage(data:bytes) else{throw APIError(message:"Foto inválida")};photo=image;showPhoto=true}catch{self.error=error.localizedDescription}
    }
}
struct PetHoursView:View{
    @Environment(\.dismiss) private var dismiss
    let settings:JSON
    let save:(JSON)->Void
    @State private var enabled=false
    @State private var open=""
    @State private var close=""
    @State private var reminder=""
    @State private var days:Set<Int>=[]
    @State private var services=""
    @State private var invalid=""
    var body:some View{
        NavigationStack{Form{
            Toggle("Bot activo",isOn:$enabled)
            Section("Horario"){TextField("Apertura HH:MM",text:$open);TextField("Cierre HH:MM",text:$close);TextField("Recordatorio HH:MM",text:$reminder)}
            Section("Días activos"){ForEach([1,2,3,4,5,6,0],id:\.self){day in Toggle(["Domingo","Lunes","Martes","Miércoles","Jueves","Viernes","Sábado"][day],isOn:Binding(get:{days.contains(day)},set:{if $0{days.insert(day)}else{days.remove(day)}}))}}
            Section("Servicios y duración"){
                Text("Un servicio por línea: nombre | minutos. El precio se define después de valorar cada mascota.").font(.footnote)
                TextEditor(text:$services).frame(minHeight:120)
            }
            if !invalid.isEmpty{Text(invalid).foregroundStyle(.orange)}
            Button("Guardar"){
                var rows:[JSON]=[],names=Set<String>()
                for line in services.components(separatedBy:.newlines) where !line.trimmingCharacters(in:.whitespaces).isEmpty {
                    let parts=line.components(separatedBy:"|").map{$0.trimmingCharacters(in:.whitespaces)}
                    guard parts.count==2,(2...60).contains(parts[0].count),let minutes=Int(parts[1]),(15...360).contains(minutes),names.insert(parts[0].lowercased()).inserted else{invalid="Revisa nombres y duración (15–360 min).";return}
                    rows.append(["name":parts[0],"minutes":minutes])
                }
                guard (1...20).contains(rows.count) else{invalid="Configura entre 1 y 20 servicios.";return}
                var next=settings;next["enabled"]=enabled;next["open"]=open;next["close"]=close;next["reminder"]=reminder;next["weekdays"]=days.sorted();next["services"]=rows;save(next)
            }
        }.navigationTitle("Disponibilidad").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cerrar"){dismiss()}}}.onAppear{enabled=settings.flag("enabled");open=settings.str("open");close=settings.str("close");reminder=settings.str("reminder");days=Set(settings["weekdays"] as? [Int] ?? []);services=settings.rows("services").map{$0.str("name")+" | "+String($0.num("minutes"))}.joined(separator:"\n")}}
    }
}
