import SwiftUI
import UIKit
import ImageIO

private struct PetAgendaItem:Identifiable{let data:JSON;var id:String{data.str("id")}}

struct PetAgendaView: View {
    @EnvironmentObject var pos:POS
    @State private var date=Date()
    @State private var filter="confirmed"
    @State private var snapshot:JSON=[:]
    @State private var error=""
    @State private var loading=false
    @State private var fetchTicket=UUID()
    @State private var fetchingScope=""
    @State private var dayCache:[String:JSON]=[:]
    @State private var monthCounts:[String:[String:Int]]=[:]
    @State private var quoteID:String?
    @State private var finalPriceID:String?
    @State private var finalPriceText=""
    @State private var price=""
    @State private var duration=""
    @State private var photo:UIImage?
    @State private var showPhoto=false
    @State private var showSettings=false
    @State private var pendingAction:JSON?
    @State private var confirm=false
    @State private var expandedID:String?=nil
    @State private var thumbnails:[String:UIImage]=[:]
    @State private var failedPhotos:Set<String>=[]
    @State private var snapshotScope=""
    @State private var chooseDate=false
    @State private var monthExpanded=false
    @State private var rebookID=""
    @State private var rebookDate=Date()
    @State private var rebookSlots:[String]=[]
    @State private var rebookHour=""
    @State private var rebookStart=0
    @State private var rebookReason=""
    @State private var rebookBusy=false
    @State private var rebookOriginal=""
    @State private var originalHour=""
    @State private var rebookError=""
    @State private var showRebook=false
    @State private var intakeMode = ""
    @State private var showManagement=false
    @State private var managementCash=false
    @State private var initialService:JSON=[:]
    @State private var showInbox=false
    @State private var showBotInfo=false
    private let filters=[("confirmed","Confirmadas del día"),("upcoming","Todas confirmadas"),("requests","Solicitudes"),("in_service","En proceso"),("completed","Listos"),("delivered","Entregadas"),("cancelled","Canceladas"),("expired","Vencidas"),("all","Historial del día")]
    private var zone:TimeZone{TimeZone(identifier:"America/Bogota") ?? .current}
    private var key:String{let f=DateFormatter();f.locale=Locale(identifier:"en_US_POSIX");f.timeZone=zone;f.dateFormat="yyyy-MM-dd";return f.string(from:date)}
    private var calendar:Calendar{var c=Calendar(identifier:.gregorian);c.timeZone=zone;c.locale=Locale(identifier:"es_CO");return c}
    private var scope:String{"\(key)-\(pos.configurationID)-\(pos.mode)"}
    private var shown:JSON{snapshotScope==scope ? snapshot:(dayCache[scope] ?? [:])}
    private var visibleRows:[JSON]{if filter=="upcoming"{return shown.rows("confirmedAppointments")};if filter=="requests"{return shown.rows("pendingAppointments")};if filter=="in_service"{return shown.rows("inServiceAppointments")};return shown.rows("appointments").filter{filter=="all" || $0.str("status")==filter}}
    private var sectionTitle:String{switch filter{case "upcoming":return "Citas confirmadas · todas las fechas";case "requests":return "Solicitudes pendientes";case "in_service":return "En proceso";case "completed":return "Listos del "+dateText(date,"d MMM");case "all":return calendar.isDate(date,inSameDayAs:Date()) ? "Citas de hoy":"Citas del "+dateText(date,"d MMM");default:return calendar.isDate(date,inSameDayAs:Date()) ? "Citas de hoy":"Citas del "+dateText(date,"d MMM")}}
    private func dateText(_ value:Date,_ pattern:String)->String{let f=DateFormatter();f.locale=Locale(identifier:"es_CO");f.timeZone=zone;f.dateFormat=pattern;return f.string(from:value)}
    private var monthKey:String{dateText(date,"yyyy-MM")}
    private var monthDays:[Date]{
        guard let start=calendar.dateInterval(of:.month,for:date)?.start,let range=calendar.range(of:.day,in:.month,for:date) else{return []}
        return range.compactMap{calendar.date(byAdding:.day,value:$0-1,to:start)}
    }
    private func moveMonth(_ step:Int){if let start=calendar.dateInterval(of:.month,for:date)?.start,let next=calendar.date(byAdding:.month,value:step,to:start){date=next}}
    private var photoScope:String{"\(pos.configurationID)-\(pos.mode)"}
    private func photoKey(_ row:JSON)->String{photoScope+"-"+row.str("id")}
    var body:some View{
        ScrollView{
            VStack(alignment:.leading,spacing:14){
                VStack(alignment:.leading,spacing:4){Text("Agenda").font(.system(size:30,weight:.bold));Text(pos.mode=="test" ? "Modo de pruebas":"Modo real").font(.caption).foregroundStyle(TarsTheme.muted)}
                if !pos.connected && shown.isEmpty{EmptyPanel(icon:"wifi.slash",title:"Sin conexión",message:"Conecta el servidor TARS PET desde Ajustes.")}
                else{
                    HStack{Button{intakeMode="Nueva cita";initialService=[:];managementCash=false;showManagement=true}label:{Label("Nueva cita",systemImage:"calendar.badge.plus")};Spacer();Button{intakeMode="Atención inmediata";initialService=[:];managementCash=false;showManagement=true}label:{Label("Atención inmediata",systemImage:"pawprint")}}.buttonStyle(.borderedProminent)
                    HStack{Button{intakeMode="";initialService=[:];managementCash=true;showManagement=true}label:{Label("Caja",systemImage:"wallet.pass")};Spacer();Button{intakeMode="";initialService=[:];managementCash=false;showManagement=true}label:{Label("Clientes",systemImage:"person.2")};Spacer();Button{showInbox=true}label:{Label(shown.num("attentionCount")>0 ? "Inbox · "+String(shown.num("attentionCount")):"Inbox",systemImage:"bubble.left.and.bubble.right")}}.font(.headline).padding(.vertical,8)
                    if !pos.connected{Text("Sin conexión · últimos datos guardados").font(.caption).foregroundStyle(.orange)}
                    Button{showBotInfo=true}label:{Label("Información del bot",systemImage:"info.circle")}.font(.subheadline.weight(.semibold))
                    monthCalendar
                    Button{chooseDate=true}label:{Label("Ver calendario completo",systemImage:"calendar")}.font(.subheadline.bold())
                    let counts=shown.obj("summary")
                    HStack(spacing:8){metric("Confirmadas",counts.num("confirmed"),state:"upcoming");metric("En proceso",counts.num("in_service"),state:"in_service");metric("Listos",counts.num("completed"),state:"completed")}
                    Text("Confirmadas y en proceso · todas las fechas. Toca una tarjeta para verlas.").font(.caption).foregroundStyle(TarsTheme.muted)
                    Button{filter="requests";expandedID=nil}label:{HStack{VStack(alignment:.leading,spacing:4){Text("Solicitudes pendientes").font(.headline).foregroundStyle(.white);Text("Por valorar o por aceptar · todas las fechas").font(.caption).foregroundStyle(TarsTheme.muted)};Spacer();Text(counts.isEmpty ? "—":String(counts.num("requests"))).font(.system(size:28,weight:.bold)).foregroundStyle(TarsTheme.accent);Image(systemName:"chevron.right").foregroundStyle(TarsTheme.muted)}.padding(14).background(TarsTheme.surface,in:RoundedRectangle(cornerRadius:17))}.buttonStyle(.plain)
                    if !shown.isEmpty && counts.isEmpty{Text("Actualiza el servidor PET para los nuevos totales.").font(.caption).foregroundStyle(.orange)}
                    HStack(alignment:.center){
                        Text(sectionTitle).font(.system(size:21,weight:.bold))
                        Spacer(minLength:6)
                        Menu{ForEach(filters,id:\.0){item in Button{filter=item.0;expandedID=nil}label:{if filter==item.0{Label(item.1,systemImage:"checkmark")}else{Text(item.1)}}}}label:{HStack(spacing:5){Text(filters.first(where:{$0.0==filter})?.1 ?? "Confirmadas").lineLimit(1);Image(systemName:"chevron.down").font(.caption2)}.font(.caption.weight(.semibold)).foregroundStyle(TarsTheme.muted).padding(10).background(TarsTheme.surface,in:RoundedRectangle(cornerRadius:12))}
                    }
                    if !error.isEmpty{Text(error).font(.footnote).foregroundStyle(.orange)}
                    if shown.isEmpty{if error.isEmpty{ProgressView().frame(maxWidth:.infinity).padding(24)}}
                    else if visibleRows.isEmpty{Text(filter=="requests" ? "No hay solicitudes pendientes.":filter=="in_service" ? "No hay mascotas en proceso.":filter=="upcoming" ? "No hay citas confirmadas.":"No hay citas para esta fecha y filtro. Toca Confirmadas para ver todas.").font(.subheadline).foregroundStyle(TarsTheme.muted).frame(maxWidth:.infinity).padding(.vertical,26).background(TarsTheme.surface,in:RoundedRectangle(cornerRadius:17))}
                    LazyVStack(spacing:11){
                        ForEach(visibleRows.map{PetAgendaItem(data:$0)}){entry in
                            appointmentRow(entry.data)
                        }
                    }
                    HStack{Button("Hoy"){filter="confirmed";date=Date()};Spacer();Button("Horarios y bot"){showSettings=true}.disabled(shown.obj("settings").isEmpty);Spacer();Button("Servicios"){showSettings=true}.disabled(shown.obj("settings").isEmpty)}.font(.subheadline.weight(.semibold)).padding(.vertical,10)
                }
            }.padding(.horizontal,16).padding(.vertical,12)
        }.background(TarsTheme.bg.ignoresSafeArea())
        .toolbar(.hidden,for:.navigationBar)
        .refreshable{await load()}
        .onChange(of:key){_ in filter="all"}.onChange(of:scope){_ in expandedID=nil;error=""}
        .onChange(of:photoScope){_ in thumbnails.removeAll();failedPhotos.removeAll();dayCache.removeAll();monthCounts.removeAll();snapshot=[:];snapshotScope="";fetchTicket=UUID();fetchingScope=""}
        .task(id:scope+"-\(pos.connected)"){
            while !Task.isCancelled&&pos.connected{
                await load()
                do{try await Task.sleep(nanoseconds:5_000_000_000)}catch{return}
            }
        }

        .sheet(isPresented:$showInbox){PetInboxView()}
        .sheet(isPresented:$showBotInfo){PetBotInfoView()}
        .sheet(isPresented:$showManagement){PetManagementView(cashier:managementCash,initialService:initialService,intakeMode:intakeMode).environmentObject(pos)}
        .sheet(isPresented:$chooseDate){calendarSheet}
        .sheet(isPresented:$showRebook){rebookSheet}
        .sheet(isPresented:$showPhoto){NavigationStack{ScrollView{if let photo{Image(uiImage:photo).resizable().scaledToFit().padding()}}.navigationTitle("Foto de la mascota").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cerrar"){showPhoto=false}}}}}
        .sheet(isPresented:Binding(get:{finalPriceID != nil},set:{if !$0{finalPriceID=nil}})){
            NavigationStack{Form{Section("Precio definitivo"){Text("Informa el valor definitivo y obtén la aprobación del cliente antes de guardarlo.");TextField("Precio COP",text:$finalPriceText).keyboardType(.numberPad)}
            Button("Cliente acepta"){guard let id=finalPriceID,let p=Int(finalPriceText),p>=0,p<=10000000 else{return};finalPriceID=nil;Task{await mutate(["action":"finalPrice","id":id,"price":p,"customerAgreed":true])}}}.navigationTitle("Precio final").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cancelar"){finalPriceID=nil}}}}
        }
        .sheet(isPresented:Binding(get:{quoteID != nil},set:{if !$0{quoteID=nil}})){
            NavigationStack{Form{
                Section("Valoración"){Text("Comprueba foto, tamaño, estado del pelo y corte. El cliente acepta una estimación. Confirma el precio definitivo después de valorar presencialmente.");TextField("Precio COP",text:$price).keyboardType(.numberPad);TextField("Duración en minutos",text:$duration).keyboardType(.numberPad)}
                Button("Enviar cotización"){guard let id=quoteID,let p=Int(price),let d=Int(duration),p>=0,p<=10000000,(15...360).contains(d) else{error="Precio o duración inválidos";return};quoteID=nil;Task{await mutate(["action":"quote","id":id,"price":p,"minutes":d])}}
            }.navigationTitle("Cotizar cita").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cancelar"){quoteID=nil}}}}
        }
        .sheet(isPresented:$showSettings){PetHoursView(settings:snapshot.obj("settings")){updated in showSettings=false;Task{await mutate(["action":"settings","settings":updated])}}}
        .confirmationDialog("Confirmar operación",isPresented:$confirm){Button("Continuar"){if let pendingAction{Task{await mutate(pendingAction)}}};Button("Cancelar",role:.cancel){pendingAction=nil}}
    }
    private var calendarSheet:some View{
        NavigationStack{ScrollView{VStack(spacing:14){monthHeader;fullMonth;Text("Los indicadores cuentan únicamente citas confirmadas.").font(.caption).foregroundStyle(TarsTheme.muted);Text("Selecciona una fecha para consultar sus citas.").font(.subheadline);ForEach(shown.rows("appointments").map{PetAgendaItem(data:$0)}){row in HStack{Text(row.data.str("hour")).foregroundStyle(TarsTheme.accent);Text(row.data.str("pet")).font(.headline);Spacer();Text(row.data.str("label")).font(.caption)}.padding(12).background(TarsTheme.surface,in:RoundedRectangle(cornerRadius:12))};if shown.isEmpty{Text("Consultando fecha…").font(.caption)}else if shown.rows("appointments").isEmpty{Text("No hay citas para esta fecha.").font(.caption).foregroundStyle(TarsTheme.muted)}}.padding(16)}.background(TarsTheme.bg).navigationTitle("Calendario completo").navigationBarTitleDisplayMode(.inline).toolbar{ToolbarItem(placement:.confirmationAction){Button("Listo"){chooseDate=false}}}}.presentationDetents([.large])
    }
    private var rebookSheet:some View{
        NavigationStack{Form{
            DatePicker("Nueva fecha",selection:$rebookDate,displayedComponents:.date).environment(\.timeZone,zone)
            Button("Consultar horarios"){Task{await fetchRebookSlots()}}.disabled(rebookBusy)
            if !rebookSlots.isEmpty{Picker("Horario",selection:$rebookHour){Text("Seleccionar horario").tag("");ForEach(rebookSlots,id:\.self){Text($0).tag($0)}}}
            Section("Cita actual"){Text(rebookOriginal);Text("Se conserva hasta que el cliente acepte. El nuevo horario se reserva temporalmente.").font(.caption).foregroundStyle(TarsTheme.muted)}
            Section("Motivo del cambio"){TextField("Explica al cliente por qué necesitas cambiar la cita",text:$rebookReason,axis:.vertical).lineLimit(2...5)}
            if !rebookError.isEmpty{Text(rebookError).foregroundStyle(.orange)}
            Button("Enviar propuesta por WhatsApp"){Task{await proposeRebook()}}.disabled(rebookBusy || rebookHour.isEmpty || rebookReason.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)
        }.onChange(of:rebookDate){_ in rebookSlots=[];rebookHour=""}.navigationTitle("Reagendar cita").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cancelar"){showRebook=false}}}}
    }
    private var monthCalendar:some View{
        VStack(spacing:8){
            monthHeader
            ScrollViewReader{proxy in
                ScrollView(.horizontal,showsIndicators:false){
                    HStack(spacing:8){
                        ForEach(monthDays,id:\.self){item in
                            let selected=calendar.isDate(item,inSameDayAs:date)
                            let weekday=["Dom","Lun","Mar","Mié","Jue","Vie","Sáb"][calendar.component(.weekday,from:item)-1]
                            Button{date=item}label:{
                                VStack(spacing:5){Text(weekday).font(.system(size:13));Text(dateText(item,"d")).font(.system(size:21,weight:.bold)).monospacedDigit();badge(item)}
                                    .foregroundStyle(selected ? TarsTheme.accent:.white)
                                    .frame(width:61,height:90)
                                    .background(selected ? Color(red:48/255.0,green:42/255.0,blue:67/255.0):TarsTheme.bg,in:RoundedRectangle(cornerRadius:13))
                                    .overlay{RoundedRectangle(cornerRadius:13).strokeBorder(selected ? TarsTheme.accent:Color.white.opacity(0.10))}
                            }.buttonStyle(.plain).accessibilityLabel(dateText(item,"EEEE d MMMM yyyy")).accessibilityAddTraits(selected ? .isSelected:[]).id(dateText(item,"yyyy-MM-dd"))
                        }
                    }
                }.onAppear{proxy.scrollTo(key,anchor:.center)}.onChange(of:key){value in withAnimation(.easeInOut(duration:0.2)){proxy.scrollTo(value,anchor:.center)}}.id(monthKey)
            }
        }.padding(10).background(TarsTheme.surface,in:RoundedRectangle(cornerRadius:18)).overlay{RoundedRectangle(cornerRadius:18).strokeBorder(.white.opacity(0.08))}
    }
    private var monthHeader:some View{
        HStack{
                Button{moveMonth(-1)}label:{Image(systemName:"chevron.left").font(.system(size:17,weight:.semibold)).frame(width:44,height:44).background(TarsTheme.bg,in:Circle()).overlay{Circle().strokeBorder(.white.opacity(0.09))}}.accessibilityLabel("Mes anterior")
                Spacer(minLength:0)
                Text(dateText(date,"MMMM yyyy").capitalized(with:Locale(identifier:"es_CO"))).font(.system(size:19,weight:.semibold)).foregroundStyle(.white).lineLimit(1).minimumScaleFactor(0.8)
                Spacer(minLength:0)
                Button{moveMonth(1)}label:{Image(systemName:"chevron.right").font(.system(size:17,weight:.semibold)).frame(width:44,height:44).background(TarsTheme.bg,in:Circle()).overlay{Circle().strokeBorder(.white.opacity(0.09))}}.accessibilityLabel("Mes siguiente")
            }.buttonStyle(.plain).foregroundStyle(TarsTheme.accent)
    }
    private func badge(_ item:Date)->some View{
        let count=monthCounts[photoScope+"-"+dateText(item,"yyyy-MM")]?[dateText(item,"yyyy-MM-dd")] ?? 0
        return Group{if count>0{Text(String(count)).font(.caption2.bold()).foregroundStyle(TarsTheme.bg).padding(.horizontal,6).padding(.vertical,3).background(TarsTheme.accent,in:Capsule())}else{Color.clear.frame(height:16)}}
    }
    private var fullMonth:some View{
        let first=monthDays.first.map{calendar.component(.weekday,from:$0)-1} ?? 0
        return LazyVGrid(columns:Array(repeating:GridItem(.flexible(),spacing:3),count:7),spacing:4){
            ForEach(["Dom","Lun","Mar","Mié","Jue","Vie","Sáb"],id:\.self){Text($0).font(.caption2).foregroundStyle(TarsTheme.muted)}
            ForEach(0..<(first+monthDays.count),id:\.self){i in
                if i<first{Color.clear.frame(height:52)}
                else{let item=monthDays[i-first];Button{date=item;filter="all";expandedID=nil}label:{VStack(spacing:3){Text(dateText(item,"d")).font(.subheadline.weight(.semibold)).monospacedDigit().frame(maxWidth:.infinity,alignment:.center);badge(item)}.frame(maxWidth:.infinity,minHeight:52,alignment:.center).background(calendar.isDate(item,inSameDayAs:date) ? TarsTheme.accent.opacity(0.20):TarsTheme.surface,in:RoundedRectangle(cornerRadius:11)).overlay{RoundedRectangle(cornerRadius:11).strokeBorder(calendar.isDate(item,inSameDayAs:date) ? TarsTheme.accent:Color.white.opacity(0.055))}}.buttonStyle(.plain)}
            }
        }.padding(10).background(TarsTheme.surface,in:RoundedRectangle(cornerRadius:18))
    }
    private func fetchRebookSlots()async{
        guard !rebookBusy else{return};rebookBusy=true;defer{rebookBusy=false}
        let selected=dateText(rebookDate,"yyyy-MM-dd"),id=rebookID
        do{let r=try await pos.request("pet-agenda",["action":"rescheduleSlots","id":id,"date":selected]);guard selected==dateText(rebookDate,"yyyy-MM-dd"),id==rebookID else{return};guard r.num("availabilityVersion")==2 else{rebookSlots=[];rebookHour="";rebookError="Actualiza el servidor PET para validar los horarios correctamente.";return};rebookSlots=(r["slots"] as? [String] ?? []).filter{$0 != originalHour && $0 != r.str("originalHour")};rebookHour="";rebookStart=r.num("expectedStart");rebookError=rebookSlots.isEmpty ? "No hay cupos. Elige otra fecha.":""}catch{rebookError=error.localizedDescription}
    }
    private func proposeRebook()async{
        guard !rebookBusy,!rebookHour.isEmpty else{return};rebookBusy=true;defer{rebookBusy=false}
        do{_ = try await pos.request("pet-agenda",["action":"proposeReschedule","id":rebookID,"date":dateText(rebookDate,"yyyy-MM-dd"),"hour":rebookHour,"expectedStart":rebookStart,"reason":rebookReason]);showRebook=false;fetchTicket=UUID();fetchingScope="";await load()}catch{rebookError=error.localizedDescription}
    }
    private func metric(_ name:String,_ count:Int,state:String)->some View{
        Button{filter=state;expandedID=nil}label:{
            VStack(alignment:.leading,spacing:9){Text(shown.obj("summary").isEmpty ? "—":String(count)).font(.system(size:32,weight:.bold)).monospacedDigit().foregroundStyle(TarsTheme.accent);Text(name).font(.system(size:13,weight:.medium)).foregroundStyle(TarsTheme.muted).lineLimit(1).minimumScaleFactor(0.75)}
                .frame(maxWidth:.infinity,minHeight:104,alignment:.leading).padding(.horizontal,13).background(TarsTheme.surface,in:RoundedRectangle(cornerRadius:17))
        }.buttonStyle(.plain)
    }
    private func statusColor(_ a:JSON)->Color{
        switch a.str("status"){case "confirmed","completed","delivered":return TarsTheme.mint;case "in_service":return Color(red:0.61,green:0.79,blue:1);case "review":return Color(red:1,green:0.81,blue:0.53);case "quoted":return TarsTheme.accent;case "cancelled":return Color(red:0.95,green:0.65,blue:0.71);default:return TarsTheme.muted}
    }
    private func localPhone(_ v:String)->String{let digits=v.filter{$0.isNumber};return digits.count==12 && digits.hasPrefix("573") ? String(digits.dropFirst(2)):v}
    private func cop(_ n:Int)->String{"$ "+String(n).replacingOccurrences(of:"(?<=\\d)(?=(\\d{3})+$)",with:".",options:.regularExpression)}
    private func stateIcon(_ a:JSON)->String{switch a.str("status"){case "confirmed":return "calendar.badge.checkmark";case "completed":return "checkmark.circle";case "delivered":return "checkmark.seal.fill";case "cancelled":return "xmark.circle";case "quoted":return "paperplane";case "review":return "exclamationmark.circle";case "in_service":return "scissors";default:return "clock"}}
    private func stateChip(_ a:JSON)->some View{
        let state=a.str("status"),color=statusColor(a)
        let icon=stateIcon(a)
        let label=state=="completed" ? "Lista para recoger":state=="in_service" ? "En servicio":a.str("label")
        return Label(label,systemImage:icon).font(.caption.weight(.semibold)).foregroundStyle(color).padding(.horizontal,9).padding(.vertical,5).background(color.opacity(0.12),in:Capsule()).overlay{Capsule().strokeBorder(color.opacity(0.28))}.fixedSize(horizontal:false,vertical:true)
    }
    private func clock(_ value:String)->(String,String){
        let parts=value.split(separator:":");guard parts.count==2,let h=Int(parts[0]),(0...23).contains(h) else{return(value,"")}
        return(String(format:"%02d:%@",h%12==0 ? 12:h%12,String(parts[1])),h>=12 ? "PM":"AM")
    }
    private func appointmentRow(_ a:JSON)->some View{
        let id=a.str("id"),opened=expandedID==id
        let species=a.str("species")
        let tint=species=="cat" ? Color(red:0.99,green:0.85,blue:0.57):TarsTheme.accent
        let glyph=species=="cat" ? "cat.fill":species=="dog" ? "dog.fill":"pawprint.fill"
        return VStack(alignment:.leading,spacing:12){
            Button{withAnimation(.easeInOut(duration:0.18)){expandedID=opened ? nil:id}}label:{
                VStack(alignment:.leading,spacing:12){
                    HStack(alignment:.center,spacing:12){
                        Image(systemName:glyph).font(.system(size:31,weight:.medium)).foregroundStyle(tint).frame(width:66,height:68).background(tint.opacity(0.13),in:RoundedRectangle(cornerRadius:16))
                        VStack(alignment:.leading,spacing:5){
                            Text(a.str("pet")).font(.title3.bold()).foregroundStyle(.white)
                            Text(a.str("service")).font(.subheadline.weight(.semibold)).foregroundStyle(TarsTheme.accent)
                            Text(a.str("owner")).font(.subheadline).foregroundStyle(TarsTheme.muted)
                            Text(localPhone(a.str("phone"))).font(.caption).foregroundStyle(TarsTheme.muted)
                        }.frame(maxWidth:.infinity,alignment:.leading)
                        Image(systemName:opened ? "chevron.down":"chevron.right").font(.caption.weight(.semibold)).foregroundStyle(TarsTheme.muted)
                    }
                    if !opened{HStack(alignment:.center){VStack(alignment:.leading,spacing:6){Label(a.str("hour")+" – "+a.str("endHour"),systemImage:"clock").font(.subheadline.weight(.semibold)).monospacedDigit().foregroundStyle(TarsTheme.muted);Text(a["price"] is NSNull || a["price"]==nil ? "Por valorar":cop(a.num("price"))).font(.system(size:26,weight:.bold,design:.rounded)).foregroundStyle(TarsTheme.mint).minimumScaleFactor(0.7)};Spacer();Image(systemName:stateIcon(a)).font(.system(size:24,weight:.medium)).foregroundStyle(statusColor(a)).frame(width:46,height:46).background(statusColor(a).opacity(0.12),in:Circle()).accessibilityLabel(a.str("label"))}.padding(12).frame(maxWidth:.infinity,alignment:.leading).background(TarsTheme.bg.opacity(0.65),in:RoundedRectangle(cornerRadius:12)).transition(.opacity)}
                }.contentShape(Rectangle())
            }.buttonStyle(.plain)
            if opened{VStack(alignment:.leading,spacing:10){Divider();appointment(a)}.transition(.opacity)}
        }.padding(14).frame(maxWidth:.infinity,alignment:.leading).background(TarsTheme.surface,in:RoundedRectangle(cornerRadius:18))
    }
    private func actionButton(_ title:String,_ icon:String,primary:Bool=false,danger:Bool=false,action:@escaping ()->Void)->some View{
        let tint=primary ? TarsTheme.mint:danger ? Color(red:0.95,green:0.65,blue:0.71):TarsTheme.accent
        return Button(action:action){Label(title,systemImage:icon).font(.subheadline.weight(.semibold)).multilineTextAlignment(.center).padding(.horizontal,10).frame(maxWidth:.infinity,minHeight:44).foregroundStyle(tint).background(tint.opacity(0.12),in:Capsule()).overlay{Capsule().strokeBorder(tint.opacity(0.28))}}.buttonStyle(.plain)
    }
    private func rebookButton(_ a:JSON)->some View{
        actionButton("Reagendar","calendar.badge.clock"){rebookID=a.str("id");rebookDate=Date(timeIntervalSince1970:Double(a.num("start"))/1000);rebookOriginal=a.str("date")+" · "+a.str("hour");originalHour=a.str("hour");rebookSlots=[];rebookHour="";rebookReason="";rebookError="";showRebook=true}
    }
    private func appointment(_ a:JSON)->some View{
        VStack(alignment:.leading,spacing:9){
                HStack{Text(a.str("hour")+" – "+a.str("endHour")).font(.subheadline.bold());Spacer();stateChip(a)}
                Text(a.str("date")).font(.caption).foregroundStyle(TarsTheme.muted)
                Text(a.str("appointmentCode").isEmpty ? a.str("id") : a.str("appointmentCode")).font(.caption.monospaced()).textSelection(.enabled)
                Text("Tamaño: "+a.str("size")+" · Sexo: "+petSexLabel(a.str("sex")));Text("Observaciones: "+a.str("observations"))
                Text(a["price"] is NSNull || a["price"]==nil ? "Precio pendiente":(a.flag("priceFinal") || ["completed","delivered"].contains(a.str("status")) ? "Precio final: ":"Valor estimado: ")+cop(a.num("price"))+" COP").foregroundStyle(TarsTheme.accent).font(.headline)
                notificationHistory(a)
                appointmentActions(a)
            }.disabled(loading)
    }
    @ViewBuilder private func notificationHistory(_ a:JSON)->some View{
        if !a.rows("notifications").isEmpty{DisclosureGroup("Historial de avisos · "+String(a.rows("notifications").count)){ForEach(a.rows("notifications").indices,id:\.self){i in let n=a.rows("notifications")[i];Text(n.str("type")+" · "+n.str("state")).font(.caption).foregroundStyle(TarsTheme.muted)}}.font(.caption)}
    }
    @ViewBuilder private func appointmentActions(_ a:JSON)->some View{
                HStack(spacing:8){if a.flag("hasPhoto"){actionButton("Ver foto","photo"){Task{await loadPhoto(a.str("id"))}}};if a.str("status")=="confirmed" && a.str("groupId").isEmpty{rebookButton(a)}}
                if a.str("status")=="review"{actionButton("Valorar y cotizar","checkmark.circle",primary:true){price="";duration=String(a.num("minutes"));quoteID=a.str("id")}}
                if !a.obj("rebookProposal").isEmpty{let p=a.obj("rebookProposal");VStack(alignment:.leading,spacing:4){Label("Esperando respuesta del cliente",systemImage:"clock").foregroundStyle(.orange);Text(p.str("date")+" · "+p.str("hour"));Text(p.str("reason")).foregroundStyle(TarsTheme.muted)}.font(.caption).padding(10).frame(maxWidth:.infinity,alignment:.leading).background(TarsTheme.bg,in:RoundedRectangle(cornerRadius:10))}

                if ["confirmed","in_service"].contains(a.str("status")){actionButton("Ajustar precio final","dollarsign.circle"){finalPriceText=String(a.num("price"));finalPriceID=a.str("id")}}
                if a.str("status")=="confirmed"{actionButton("Iniciar servicio","play.circle.fill",primary:true){ask(["action":"state","id":a.str("id"),"status":"in_service"])}}
                if a.str("status")=="in_service"{actionButton("Marcar lista para recoger","checkmark.circle.fill",primary:true){ask(["action":"state","id":a.str("id"),"status":"completed"])}}
                if a.str("status")=="completed"{actionButton("Entregar y cobrar","wallet.pass",primary:true){initialService=a;managementCash=true;showManagement=true}}
                if ["completed","delivered"].contains(a.str("status")){
                    let state=a.str("printStatus"),copy=["sent","uncertain"].contains(state)
                    Text(state=="sending" ? "Impresión en curso":state=="uncertain" ? "Impresión no confirmada · revisa el papel":state=="sent" ? "Comprobante enviado a USB":"Comprobante de servicio · pago no registrado").font(.caption).foregroundStyle(TarsTheme.muted)
                    if state != "sending"{Button(copy ? "Imprimir copia":"Imprimir comprobante"){ask(["action":"print","id":a.str("id"),"confirmCopy":copy])}}
                }
                if ["review","quoted","confirmed"].contains(a.str("status")){actionButton("Cancelar cita","xmark.circle",danger:true){ask(["action":"cancel","id":a.str("id")])}}
    }
    private func ask(_ action:JSON){pendingAction=action;confirm=true}
    private func load()async{
        let captured=scope
        guard !loading,pos.connected,fetchingScope != captured else{return}
        let ticket=UUID(),day=key,month=monthKey,context=photoScope
        fetchTicket=ticket;fetchingScope=captured
        defer{if fetchTicket==ticket{fetchingScope=""}}
        let previous=shown
        var payload:JSON=["action":"list","date":day,"filter":"all"]
        if !previous.str("revision").isEmpty{payload["revision"]=previous.str("revision")}
        do{
            let value=try await pos.request("pet-agenda",payload)
            guard !Task.isCancelled,fetchTicket==ticket,captured==scope else{return}
            if !value.flag("unchanged"){
                if !NSDictionary(dictionary:previous).isEqual(to:value){
                    snapshot=value;snapshotScope=captured
                    if dayCache.count>=45{dayCache.removeAll(keepingCapacity:true)}
                    dayCache[captured]=value
                }
                let counts=value.obj("confirmedByDate").compactMapValues{$0 as? Int}
                let monthScope=context+"-"+month
                if monthCounts[monthScope] != counts{if monthCounts.count>=18{monthCounts.removeAll()};monthCounts[monthScope]=counts}
            }
            if !error.isEmpty{error=""}
        }catch{if !Task.isCancelled,fetchTicket==ticket,captured==scope{self.error=error.localizedDescription}}
    }
    private func mutate(_ payload:JSON)async{
        guard !loading else{return}
        fetchTicket=UUID();fetchingScope="";loading=true
        do{let result=try await pos.request("pet-agenda",payload);error="";if payload.str("action")=="print"{pos.notice=result.str("message")}}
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

struct PetMessagesView:View{
 @EnvironmentObject var pos:POS
 @State private var welcome=""
 @State private var closing=""
 @State private var loaded=false
 @State private var busy=false
 @State private var error=""
 var body:some View{
  Form{
   Section("Bienvenida"){TextEditor(text:$welcome).frame(minHeight:100)}
   Section("Cierre de atención"){TextEditor(text:$closing).frame(minHeight:100);Text("Se añade al confirmar, cerrar una solicitud o avisar que la mascota está lista.").font(.caption)}
   if !error.isEmpty{Text(error).font(.footnote).foregroundStyle(.orange)}
   Button("Guardar mensajes"){Task{await save()}}.disabled(!loaded||busy||welcome.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty||closing.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty||welcome.count>1000||closing.count>1000)
   Button("Recargar"){Task{await load()}}.disabled(busy)
  }.navigationTitle("Mensajes de WhatsApp").task{await load()}
 }
 private func load()async{busy=true;defer{busy=false};do{let d=try await pos.request("pet-agenda",["action":"messages"]);welcome=d.str("welcome");closing=d.str("closing");loaded=true;error=""}catch{loaded=false;self.error=error.localizedDescription}}
 private func save()async{busy=true;defer{busy=false};do{let d=try await pos.request("pet-agenda",["action":"setMessages","welcome":welcome,"closing":closing]);error=d.str("message")}catch{self.error=error.localizedDescription}}
}
