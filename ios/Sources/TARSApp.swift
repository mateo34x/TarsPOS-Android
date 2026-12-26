import SwiftUI
import PhotosUI
import PDFKit
import ImageIO
import UniformTypeIdentifiers

@main struct TARSApp: App {
    @StateObject private var pos=POS()
    var body: some Scene {WindowGroup {Root().environmentObject(pos)}}
}
struct Root: View {
    @EnvironmentObject var pos:POS
    @Environment(\.scenePhase) var phase
    @State private var tab=0
    var body: some View {
        TabView(selection:$tab) {
            NavigationStack {Home(tab:$tab)}.tabItem{Label("Inicio",systemImage:"house")}.tag(0)
            NavigationStack {Orders()}.tabItem{Label("Pedidos",systemImage:"list.clipboard")}.tag(1)
            NavigationStack {Inbox()}.tabItem{Label("Inbox",systemImage:"bubble.left.and.bubble.right")}.tag(2)
            NavigationStack {Cashier()}.tabItem{Label("Caja",systemImage:"cart")}.tag(3)
            NavigationStack {Settings()}.tabItem{Label("Ajustes",systemImage:"gearshape")}.tag(4)
        }
        .tint(TarsTheme.accent)
        .preferredColorScheme(.dark)
        .toolbarBackground(TarsTheme.surface,for:.tabBar)
        .task(id:"\(phase)-\(pos.networkChange)-\(pos.configurationID)"){if phase == .active{await pos.poll()}}
        .task(id:"\(phase)-\(pos.networkChange)-\(pos.configurationID)-\(pos.mode)"){if phase == .active{await pos.streamInbox()}}
        .alert("TARS POS",isPresented:Binding(get:{!pos.notice.isEmpty},set:{if !$0{pos.notice=""}})){Button("Aceptar"){pos.notice=""}} message:{Text(pos.notice)}
    }
}

enum TarsTheme {
    static let bg = Color(red:0.045,green:0.045,blue:0.065)
    static let surface = Color(red:0.115,green:0.115,blue:0.145)
    static let accent = Color(red:0.78,green:0.72,blue:0.97)
    static let mint = Color(red:0.58,green:0.88,blue:0.73)
    static let muted = Color(red:0.71,green:0.71,blue:0.76)
    static let ink = Color(red:0.10,green:0.08,blue:0.17)
}
struct Panel<Content:View>:View {
    let content:Content
    init(@ViewBuilder content:()->Content){self.content=content()}
    var body:some View{
        content.padding(16).frame(maxWidth:.infinity,alignment:.leading)
            .background(TarsTheme.surface,in:RoundedRectangle(cornerRadius:22))
            .overlay{RoundedRectangle(cornerRadius:22).strokeBorder(.white.opacity(0.06),lineWidth:1)}
    }
}
struct TagPill:View{
    let text:String;let color:Color
    var body:some View{Text(text).font(.caption.weight(.semibold)).foregroundStyle(color)
        .padding(.horizontal,10).padding(.vertical,6).background(color.opacity(0.14),in:Capsule())}
}
struct PageHeader:View{
    let title:String;let subtitle:String
    var body:some View{VStack(alignment:.leading,spacing:4){Text(title).font(.system(size:32,weight:.bold));Text(subtitle).font(.subheadline).foregroundStyle(TarsTheme.muted)}.frame(maxWidth:.infinity,alignment:.leading).padding(.top,4)}
}
struct EmptyPanel:View{
    let icon:String;let title:String;let message:String
    var body:some View{Panel{VStack(spacing:12){Image(systemName:icon).font(.system(size:32,weight:.light)).foregroundStyle(TarsTheme.accent);Text(title).font(.headline);Text(message).font(.subheadline).foregroundStyle(TarsTheme.muted).multilineTextAlignment(.center)}.frame(maxWidth:.infinity).padding(.vertical,22)}}
}
struct Home: View {
    @EnvironmentObject var pos:POS
    @Binding var tab:Int
    var body: some View {
        ScrollView{
            VStack(alignment:.leading,spacing:18){
                HStack(alignment:.center){
                    VStack(alignment:.leading,spacing:3){
                        Text(pos.dashboard.str("businessName","TARS POS")).font(.system(size:29,weight:.semibold))
                        if pos.dashboard["businessName"] != nil { Text("TARS POS").font(.caption.weight(.semibold)).tracking(2).foregroundStyle(TarsTheme.muted) }
                    }
                    Spacer()
                    TagPill(text:pos.mode=="real" ? "REAL":"PRUEBAS",color:TarsTheme.accent)
                }
                Panel{
                    VStack(spacing:12){
                        statusLine("Servidor",pos.connected ? "Conectado":"Sin conexión",pos.connected ? "wifi":"wifi.slash",pos.connected ? TarsTheme.mint:.orange)
                        Divider()
                        statusLine("WhatsApp",pos.mode=="test" ? "Modo de pruebas":pos.dashboard.flag("online")&&pos.connected ? "Conectado":"No disponible","bubble.left.and.bubble.right",pos.dashboard.flag("online")&&pos.connected ? TarsTheme.mint:TarsTheme.muted)
                        if !pos.connected{
                            Button{tab=4}label:{HStack{Text("Configurar conexión");Spacer();Image(systemName:"chevron.right")}.font(.subheadline.weight(.semibold))}
                            .buttonStyle(.plain).foregroundStyle(TarsTheme.accent)
                        }
                    }
                }
                salesCard
                Text("Operación").font(.title2.bold())
                HStack(spacing:9){
                    stat("Pendientes","clock","pending","pending")
                    stat("Preparando","flame","preparing","kitchen")
                    stat("Despachados","truck.box","dispatched","dispatched")
                }
                Text("Administración").font(.title2.bold())
                LazyVGrid(columns:[GridItem(.flexible(),spacing:10),GridItem(.flexible(),spacing:10)],spacing:10){
                    Button{openOrders("active")}label:{shortcut("Pedidos","Todos los canales","list.clipboard")}.buttonStyle(.plain)
                    Button{openOrders("kitchen")}label:{shortcut("Cocina","Cola de pedidos","flame")}.buttonStyle(.plain)
                    Button{openOrders("deliveries")}label:{shortcut("Domicilios","Envíos asignados","truck.box")}.buttonStyle(.plain)
                    NavigationLink{SalesSummary()}label:{shortcut("Ventas","Resumen y pagos","chart.bar.xaxis")}.buttonStyle(.plain)
                    Button{tab=2}label:{shortcut("Inbox","Atención al cliente","bubble.left.and.bubble.right")}.buttonStyle(.plain)
                    Button{tab=3}label:{shortcut("Caja","Nueva venta","cart")}.buttonStyle(.plain)
                }
            }.padding(.horizontal,16).padding(.vertical,14)
        }.background(TarsTheme.bg.ignoresSafeArea()).navigationBarTitleDisplayMode(.inline).toolbar(.hidden,for:.navigationBar).refreshable{await pos.refresh()}
    }
    func openOrders(_ filter:String){pos.filter=filter;tab=1;Task{await pos.refresh()}}
    func value(_ key:String)->String{pos.dashboard.isEmpty ? "—":money(pos.dashboard.num(key))}
    func statusLine(_ title:String,_ subtitle:String,_ icon:String,_ color:Color)->some View{
        HStack(spacing:12){Image(systemName:icon).font(.title3.weight(.medium)).foregroundStyle(color).frame(width:32);VStack(alignment:.leading,spacing:3){Text(title).font(.subheadline.weight(.semibold));Text(subtitle).font(.caption).foregroundStyle(TarsTheme.muted)};Spacer();Circle().fill(color).frame(width:8,height:8)}
    }
    var salesCard:some View{
        VStack(alignment:.leading,spacing:12){
            HStack(alignment:.top){
                VStack(alignment:.leading,spacing:5){Text("Ventas de hoy").font(.headline);Text(value("sales")).font(.system(size:38,weight:.bold,design:.rounded)).monospacedDigit().minimumScaleFactor(0.55).lineLimit(1)}
                Spacer()
                Image(systemName:"chart.bar.fill").font(.title2).padding(13).background(TarsTheme.ink.opacity(0.09),in:RoundedRectangle(cornerRadius:14))
            }
            if !pos.connected{Text(pos.dashboard.isEmpty ? "Conecta el servidor para consultar ventas":"Últimos datos recibidos · sin conexión").font(.caption)}
            Divider().overlay(TarsTheme.ink.opacity(0.10))
            HStack{
                saleMetric("WhatsApp",value("whatsappSales"))
                Spacer()
                saleMetric("Punto físico",value("posSales"))
            }
            HStack{
                Text(pos.dashboard.isEmpty ? "— pedidos":"\(pos.dashboard.num("salesCount")) pedidos")
                Spacer()
                Button{tab=3}label:{Label("Nueva venta",systemImage:"plus.circle.fill").font(.subheadline.bold())}.buttonStyle(.plain)
            }.font(.caption.weight(.semibold))
        }.padding(18).foregroundStyle(TarsTheme.ink)
            .frame(maxWidth:.infinity,alignment:.leading)
            .background(LinearGradient(colors:[Color(red:0.86,green:0.82,blue:0.98),TarsTheme.accent],startPoint:.topLeading,endPoint:.bottomTrailing),in:RoundedRectangle(cornerRadius:25))
    }
    func saleMetric(_ title:String,_ value:String)->some View{
        VStack(alignment:.leading,spacing:4){Text(title).font(.caption);Text(value).font(.system(size:19,weight:.bold,design:.rounded)).monospacedDigit().lineLimit(1).minimumScaleFactor(0.6)}
    }
    func stat(_ title:String,_ icon:String,_ key:String,_ filter:String)->some View{
        Button{openOrders(filter)}label:{
            VStack(spacing:7){
                Image(systemName:icon).font(.system(size:21,weight:.medium)).foregroundStyle(TarsTheme.accent)
                Text(pos.dashboard.isEmpty ? "—":String(pos.dashboard.obj("stateCounts").num(key))).font(.system(size:27,weight:.bold,design:.rounded)).monospacedDigit()
                Text(title).font(.caption).foregroundStyle(TarsTheme.muted).lineLimit(1).minimumScaleFactor(0.7)
            }.frame(maxWidth:.infinity).padding(.vertical,16).background(TarsTheme.surface,in:RoundedRectangle(cornerRadius:20))
        }.buttonStyle(.plain)
    }
    func shortcut(_ title:String,_ subtitle:String,_ icon:String)->some View{
        HStack(spacing:9){
            Image(systemName:icon).font(.system(size:19,weight:.medium)).foregroundStyle(TarsTheme.accent).frame(width:40,height:40).background(TarsTheme.accent.opacity(0.12),in:RoundedRectangle(cornerRadius:12))
            VStack(alignment:.leading,spacing:3){Text(title).font(.subheadline.bold());Text(subtitle).font(.caption2).foregroundStyle(TarsTheme.muted).lineLimit(2)}
            Spacer(minLength:0)
            Image(systemName:"chevron.right").font(.caption2).foregroundStyle(TarsTheme.muted)
        }.padding(12).frame(maxWidth:.infinity,minHeight:78,alignment:.leading).background(TarsTheme.surface,in:RoundedRectangle(cornerRadius:18))
    }
}
struct SalesSummary:View{
    @EnvironmentObject var pos:POS
    @State private var day=Date()
    @State private var report:JSON=[:]
    @State private var reportError=""
    @State private var reportOrders:[JSON]=[]
    @State private var reportOffset:Int?
    @State private var reportLoading=false
    private let businessTimeZone=TimeZone(identifier:"America/Bogota") ?? .current
    private var dayKey:String{
        let f=DateFormatter();f.locale=Locale(identifier:"en_US_POSIX");f.timeZone=businessTimeZone;f.dateFormat="yyyy-MM-dd";return f.string(from:day)
    }
    var body:some View{
        ScrollView{VStack(alignment:.leading,spacing:16){
            PageHeader(title:pos.remote ? "Ventas de hoy":"Informe de ventas",subtitle:pos.mode=="real" ? "Producción · pesos colombianos":"Modo pruebas · pesos colombianos")
            if !pos.remote{
                DatePicker("Fecha",selection:$day,in:...Date(),displayedComponents:.date).environment(\.timeZone,businessTimeZone)
                Button("Volver a hoy"){day=Date()}
            }
            if !reportError.isEmpty{Text(reportError).font(.caption).foregroundStyle(.orange)}
            if pos.remote ? pos.dashboard.isEmpty : report.isEmpty{EmptyPanel(icon:"wifi.slash",title:"Sin datos",message:"Conecta el servidor para consultar los informes.")}
            else{
                let d=pos.remote ? pos.dashboard:report
                Panel{VStack(alignment:.leading,spacing:8){Text("Total registrado").font(.subheadline);Text(money(d.num("sales"))).font(.system(size:36,weight:.bold,design:.rounded)).foregroundStyle(TarsTheme.accent);Text("\(d.num("salesCount")) pedidos")}}
                Panel{VStack(spacing:14){LabeledContent("WhatsApp",value:money(d.num("whatsappSales")));Divider();LabeledContent("Punto físico",value:money(d.num("posSales")));Divider();LabeledContent("Efectivo",value:money(d.num("cashSales")));Divider();LabeledContent("Transferencia",value:money(d.num("transferSales")))}}
                if !pos.remote{
                    Panel{VStack(spacing:12){
                        LabeledContent("Cancelaciones",value:String(d.num("cancelled")))
                        LabeledContent("Sin fecha exacta",value:String(d.num("cancelledUnknown")))
                        let units=d["units"] as? [Int] ?? []
                        ForEach(Array(units.enumerated()).filter{$0.offset<pos.dashboard.rows("products").count && $0.element>0},id:\.offset){entry in LabeledContent(pos.dashboard.rows("products")[entry.offset].str("name"),value:String(entry.element))}
                        LabeledContent("Otros productos",value:String(d.num("otherUnits")))
                    }}
                    if !reportOrders.isEmpty { Text("Registros del día").font(.headline) }
                    ForEach(reportOrders.map{ $0.str("id") },id:\.self){id in
                        if let order=reportOrders.first(where:{ $0.str("id")==id }) { Panel{OrderRow(order:order)} }
                    }
                    if reportOffset != nil { Button("Cargar más registros"){Task{await load(more:true)}}.disabled(reportLoading) }
                }
            }
        }.padding(16)}.background(TarsTheme.bg.ignoresSafeArea()).navigationTitle("Ventas").navigationBarTitleDisplayMode(.inline)
        .task(id:dayKey+pos.mode+pos.configurationID.uuidString){await load()}
        .refreshable{await load()}
    }
    func load(more:Bool = false) async {
        if pos.remote{await pos.refresh();return}
        let key=dayKey,mode=pos.mode,configuration=pos.configurationID
        if more && reportLoading { return }
        reportLoading=true
        let offset=more ? reportOffset ?? 0 : 0
        if !more { report=[:];reportOrders=[];reportOffset=nil }
        reportError=""
        defer {
            if key==dayKey && mode==pos.mode && configuration==pos.configurationID && !Task.isCancelled { reportLoading=false }
        }
        do {
            let result=try await pos.request("dashboard",nil,[.init(name:"view",value:"day"),.init(name:"day",value:key),
                .init(name:"limit",value:"25"),.init(name:"offset",value:String(offset))])
            guard !Task.isCancelled,key==dayKey,mode==pos.mode,configuration==pos.configurationID else{return}
            let data=result.obj("report")
            guard data.str("day")==key,result.str("deployment")=="commercial",result.flag("test") == (mode=="test") else {
                throw APIError(message:"Informe no disponible para este entorno")
            }
            let seen=Set(reportOrders.map{ $0.str("id") })
            reportOrders += result.rows("orders").filter{ !seen.contains($0.str("id")) }
            reportOffset=result["nextOffset"] as? Int
            report=data
        }catch{if !Task.isCancelled,key==dayKey,mode==pos.mode,configuration==pos.configurationID{reportError=error.localizedDescription}}
    }
}
struct OrderRow: View {
    let order:JSON
    var statusColor:Color{
        if ["verify_transfer","quote"].contains(order.str("stage")){return .orange}
        switch order.str("fulfillment"){
        case "delivered":return TarsTheme.mint
        case "dispatched":return .cyan
        case "preparing":return order.str("stage")=="confirmed" ? .orange:TarsTheme.accent
        default:return TarsTheme.accent
        }
    }
    var body:some View{
        VStack(alignment:.leading,spacing:10){
            HStack(alignment:.top){
                Text(order.str("id").hasPrefix("d-") ? "Solicitud":"#"+order.str("id")).font(.system(size:21,weight:.bold,design:.rounded))
                Spacer(minLength:6);TagPill(text:order.str("status","Pedido"),color:statusColor)
            }
            Text(order.str("name","Cliente")).font(.headline)
            HStack(spacing:6){Image(systemName:order.str("source")=="pos" ? "storefront":"bubble.left");Text(order.str("source")=="pos" ? "Punto físico":"WhatsApp");if !order.str("delivery").isEmpty{Text("·");Text(order.str("delivery")=="delivery" ? "Domicilio":"Recogida")}}.font(.caption).foregroundStyle(TarsTheme.muted)
            ForEach(order.rows("items").indices,id:\.self){i in let item=order.rows("items")[i];Text("\(item.num("qty")) × \(item.str("name"))").font(.subheadline)}
            Divider()
            HStack{
                VStack(alignment:.leading,spacing:3){Text(order.str("payment")=="mixed" ? "Mixto":order.str("payment")=="transfer" ? "Transferencia":order.str("payment")=="cash" ? "Efectivo":"Pago pendiente").font(.caption);if order.str("payment")=="mixed"{Text("Transferencia: "+money(order.num("transferAmount"))+" · Efectivo: "+money(order.num("cashAmount"))).font(.caption2);if order.num("cashPending")>0{Text("Por recaudar: "+money(order.num("cashPending"))).font(.caption2).foregroundStyle(.orange)}};if ["transfer","mixed"].contains(order.str("payment")){Text(order.flag("verified") ? "Verificada":"Pendiente de verificar").font(.caption2).foregroundStyle(order.flag("verified") ? TarsTheme.mint:.orange)}}
                Spacer()
                Text(money(order.num("total"))).font(.system(size:24,weight:.bold,design:.rounded)).monospacedDigit().minimumScaleFactor(0.6).lineLimit(1)
            }
            if order.flag("locationChangePending"){Label("Cambio de domicilio pendiente",systemImage:"exclamationmark.triangle").font(.caption).foregroundStyle(.orange)}
        }.frame(maxWidth:.infinity,alignment:.leading)
    }
}
struct Orders:View {
    @EnvironmentObject var pos:POS
    var filters: [(String, String)] {
        if pos.remote { return [("active","Activos"),("all","Todos"),("kitchen","Cocina")] }
        return [("requests","Solicitudes"),("active","Activos"),("kitchen","Cocina"),("finished","Finalizados"),
                ("all","Todos"),("pending","Pendientes"),("dispatched","Despachados"),("assign","Por asignar"),
                ("deliveries","Domicilios"),("reprint","Reimpresión")]
    }
    var body:some View{
        ScrollView{
            LazyVStack(alignment:.leading,spacing:12){
                PageHeader(title:"Pedidos",subtitle:pos.mode=="real" ? "TARS POS · REAL":"TARS POS · PRUEBAS")
                ScrollView(.horizontal,showsIndicators:false){
                    HStack(spacing:8){
                        ForEach(filters.indices,id:\.self){i in let f=filters[i];Button{pos.filter=f.0}label:{Text(f.1).font(.subheadline.weight(.semibold)).padding(.vertical,11).padding(.horizontal,15).foregroundStyle(pos.filter==f.0 ? TarsTheme.ink:Color.white).background(pos.filter==f.0 ? TarsTheme.accent:TarsTheme.surface,in:Capsule())}.buttonStyle(.plain)}
                    }
                }
                if !pos.connected{Text("Sin conexión · actualiza o revisa Ajustes").font(.caption).foregroundStyle(.orange)}
                if pos.orders.isEmpty{EmptyPanel(icon:"list.clipboard",title:pos.connected ? "Sin pedidos":"Sin datos disponibles",message:pos.connected ? "No hay pedidos en esta categoría.":"Conecta el servidor para consultar los pedidos.")}
                ForEach(pos.orders.map{$0.str("id")},id:\.self){id in
                    if let o=pos.orders.first(where:{$0.str("id")==id}){
                        NavigationLink{OrderDetail(id:id)}label:{Panel{OrderRow(order:o)}}.buttonStyle(.plain)
                    }
                }
                if pos.nextOffset != nil{Button("Cargar más"){Task{await pos.more()}}.frame(maxWidth:.infinity).padding(12)}
            }.padding(16)
        }.background(TarsTheme.bg.ignoresSafeArea()).navigationBarTitleDisplayMode(.inline).toolbar(.hidden,for:.navigationBar).refreshable{await pos.refresh()}.onChange(of:pos.filter){_ in Task{await pos.refresh()}}
    }
}
struct OrderDetail:View {
    @EnvironmentObject var pos:POS
    let id:String
    @State private var proof=false
    @State private var quote=""
    var order:JSON{pos.orders.first{$0.str("id")==id} ?? [:]}
    var chat:JSON?{pos.chats.first{$0.obj("draftOrder").str("id")==id || $0.obj("activeOrder").str("id")==id}}
    var quoteValue:Int?{guard let v=Int(quote.trimmingCharacters(in:.whitespaces)),v>=0,v<=99_999_999 else{return nil};return v}
    var body:some View{
        List{
            if order.isEmpty{Text("Actualiza la lista de pedidos.")}
            else {
                OrderRow(order:order)
                Section("Productos"){ForEach(order.rows("items").indices,id:\.self){i in let item=order.rows("items")[i];Text("\(item.num("qty")) × \(item.str("name"))")};LabeledContent("Domicilio",value:money(order.num("deliveryFee")));Text(order.str("address"));Text(order.str("phone"));Text(order.str("payment"))}
                Section("Historial de impresión"){
                    if order.str("printStatus") == "uncertain"{Text("Revisa el papel antes de reimprimir.").foregroundStyle(.orange)}
                    let entries=order.rows("printHistory")
                    if entries.isEmpty{Text("Sin registros disponibles").foregroundStyle(.secondary)}
                    ForEach(Array(entries.indices.reversed()),id:\.self){i in
                        let h=entries[i]
                        let labels=["sending":"Enviando","sent":"Enviada","uncertain":"No confirmada","manual":"Manual","disabled":"Desactivada"]
                        VStack(alignment:.leading){Text(labels[h.str("state")] ?? h.str("state"));Text(Date(timeIntervalSince1970:Double(h.num("at"))/1000),style:.date);Text(Date(timeIntervalSince1970:Double(h.num("at"))/1000),style:.time);Text(h.str("reason")).foregroundStyle(.secondary)}
                    }
                }
                if let c=chat{NavigationLink("Abrir conversación"){Chat(id:c.str("id"))}}
                if order.flag("hasProof")||order.flag("hasPhoto"){Button("Ver comprobante"){proof=true}}
                if order.str("stage")=="quote"{
                    Section("Cotizar domicilio"){
                        if let lat=(order.obj("coords")["lat"] as? NSNumber)?.doubleValue,
                           let lng=(order.obj("coords")["lng"] as? NSNumber)?.doubleValue,
                           lat.isFinite,lng.isFinite,abs(lat)<=90,abs(lng)<=180,
                           let url=URL(string:"https://www.google.com/maps/search/?api=1&query=\(lat),\(lng)"){
                            Link("Ver ubicación en Google Maps",destination:url)
                        }
                        TextField("Valor en pesos",text:$quote).keyboardType(.numberPad)
                        ConfirmAction(title:"Enviar cotización",path:"action",payload:["action":"quote","id":order.str("id"),"expected":"quote","revision":order.num("stateRevision"),"value":quoteValue ?? -1]).disabled(quoteValue==nil)
                    }
                }
                if order.str("stage")=="verify_transfer"{
                    Section("Verificar pago"){
                        ConfirmAction(title:"Aprobar transferencia",path:"action",payload:["action":"proof","id":order.str("id"),"expected":"verify_transfer","revision":order.num("stateRevision"),"value":"approve"],message:"Comprueba el abono real en el banco antes de aprobar.")
                        ConfirmAction(title:"Solicitar otro comprobante",path:"action",payload:["action":"proof","id":order.str("id"),"expected":"verify_transfer","revision":order.num("stateRevision"),"value":"reject"],message:"Se notificará al cliente.")
                    }
                }
                if order.str("stage")=="confirmed"{OrderActions(order:order)}
            }
        }.scrollContentBackground(.hidden).background(TarsTheme.bg).navigationTitle("Detalle").navigationBarTitleDisplayMode(.inline).sheet(isPresented:$proof){Proof(id:id,physical:order.flag("hasPhoto"))}
    }
}
struct ConfirmAction:View {
    @EnvironmentObject var pos:POS
    let title:String;let path:String;let payload:JSON
    var message="Confirma esta operación en el servidor."
    @State private var showing=false
    var body:some View{Button(title){showing=true}.disabled(pos.busy || !pos.connected).confirmationDialog(title,isPresented:$showing,titleVisibility:.visible){Button("Confirmar"){Task{await pos.send(path,payload)}};Button("Volver",role:.cancel){}}message:{Text(message)}}
}
struct OrderActions:View {
    @EnvironmentObject var pos:POS
    let order:JSON
    var state:String{order.str("fulfillment")}
    var body:some View {
        Section("Estado"){
            ForEach(["pending","preparing","dispatched","delivered"],id:\.self){v in
                if (state=="pending"&&v=="preparing")||(state=="preparing"&&["pending","dispatched"].contains(v))||(state=="dispatched"&&v=="delivered"){
                    ConfirmAction(title:v=="delivered" && order.num("cashPending")>0 ? "Confirmar recaudo de "+money(order.num("cashPending"))+" y entrega":["pending":"Pendiente","preparing":"Preparar","dispatched":order.str("delivery")=="pickup" ? "Listo para recoger":"Despachar","delivered":order.str("delivery")=="pickup" ? "Recogido":"Entregado"][v]!,path:"action",payload:payload("state",v).merging(["cashConfirmed":v=="delivered" && order.num("cashPending")>0]){_,new in new}).disabled(order.flag("locationChangePending")&&v=="dispatched")
                }
            }
            if ["pending","preparing"].contains(state)&&order.str("payment")=="cash" && !order.flag("locationChangePending") && (order.str("source") != "pos" || pos.mode=="test"){ConfirmAction(title:"Cancelar pedido",path:"action",payload:payload("state","cancelled"))}
            if !pos.remote {
                if order.str("delivery")=="delivery" && ["pending","preparing","dispatched"].contains(state){
                    ForEach(pos.dashboard.rows("staff").filter{$0.str("role")=="domiciliario"}.map{$0.str("id")},id:\.self){id in
                        ConfirmAction(title:"Asignar "+id,path:"action",payload:payload("assign",id))
                    }
                }
                ConfirmAction(title:"Reimprimir copia",path:"action",payload:payload("reprint",""),message:"Comprueba antes que no exista un envío de impresión incierto.")
            }
        }
    }
    func payload(_ action:String,_ value:String)->JSON{["action":action,"id":order.str("id"),"expected":state,"revision":order.num("stateRevision"),"value":value]}
}

struct Inbox:View {
    @EnvironmentObject var pos:POS
    @State private var search=""
    @State private var filter="all"
    var filtered:[JSON]{
        pos.chats.filter{c in
            let pending=c.obj("draftOrder").str("stage")=="verify_transfer" || (!c.flag("automated")&&c.str("assigned")=="customer") || c.obj("activeOrder").flag("locationChangePending")
            let match=filter=="all" || (filter=="pending"&&pending) || (filter=="human" && !c.flag("automated"))
            return match && (search.isEmpty || c.str("name").localizedCaseInsensitiveContains(search) || c.str("id").localizedCaseInsensitiveContains(search))
        }
    }
    var body:some View{
        ScrollView{LazyVStack(alignment:.leading,spacing:12){
            PageHeader(title:"Inbox",subtitle:"Conversaciones de WhatsApp")
            HStack{Image(systemName:"magnifyingglass").foregroundStyle(TarsTheme.muted);TextField("Buscar cliente",text:$search)}.padding(13).background(TarsTheme.surface,in:RoundedRectangle(cornerRadius:15))
            HStack(spacing:8){inboxFilter("Todas","all");inboxFilter("Pendientes","pending");inboxFilter("Humanas","human")}
            if !pos.connected{Text("Sin conexión al servidor").font(.caption).foregroundStyle(.orange)}
            if filtered.isEmpty{EmptyPanel(icon:"bubble.left.and.bubble.right",title:"Sin conversaciones",message:pos.connected ? "No hay conversaciones para este filtro.":"Conecta TARS para recibir los mensajes.")}
            ForEach(filtered.map{$0.str("id")},id:\.self){id in
                if let c=filtered.first(where:{$0.str("id")==id}){
                    NavigationLink{Chat(id:id)}label:{
                        Panel{
                            HStack(alignment:.top,spacing:12){
                                Text(String(c.str("name","Cliente").prefix(1)).uppercased()).font(.title2.bold()).foregroundStyle(TarsTheme.ink).frame(width:46,height:46).background(TarsTheme.accent,in:RoundedRectangle(cornerRadius:15))
                                VStack(alignment:.leading,spacing:6){
                                    HStack{Text(c.str("name","Cliente")).font(.headline);Spacer();Image(systemName:"chevron.right").font(.caption).foregroundStyle(TarsTheme.muted)}
                                    Text(c.rows("messages").last?.str("text") ?? "Conversación abierta").font(.subheadline).lineLimit(2).foregroundStyle(TarsTheme.muted)
                                    TagPill(text:c.obj("draftOrder").str("status",c.flag("automated") ? "Atención automática":"Atención humana"),color:c.obj("draftOrder").str("stage")=="verify_transfer" ? .orange:TarsTheme.accent)
                                }
                            }
                        }
                    }.buttonStyle(.plain)
                }
            }
        }.padding(16)}.background(TarsTheme.bg.ignoresSafeArea()).navigationBarTitleDisplayMode(.inline).toolbar(.hidden,for:.navigationBar).refreshable{await pos.refresh()}
    }
    func inboxFilter(_ title:String,_ key:String)->some View{
        Button{filter=key}label:{Text(title).font(.caption.weight(.semibold)).frame(maxWidth:.infinity).padding(.vertical,11).foregroundStyle(filter==key ? TarsTheme.ink:Color.white).background(filter==key ? TarsTheme.accent:TarsTheme.surface,in:Capsule())}.buttonStyle(.plain)
    }
}
struct Chat:View {
    @EnvironmentObject var pos:POS
    let id:String
    @State private var message=""
    @State private var attempt:String?=nil
    @State private var requestId=UUID().uuidString.lowercased()
    @State private var assisted=false
    @State private var proof=false
    @State private var quote=""
    var c:JSON{pos.chats.first{$0.str("id")==id} ?? [:]}
    var draft:JSON{c.obj("draftOrder")}
    var active:JSON{c.obj("activeOrder")}
    var body:some View{
        List{
            if c.isEmpty{Text("Conversación finalizada o no disponible")}
            else{
                Section("Atención"){
                    ConfirmAction(title:"Aceptar atención",path:"inbox",payload:["action":"claim","id":id])
                    if !c.flag("automated"){ConfirmAction(title:"Finalizar y devolver al bot",path:"inbox",payload:["action":"close","id":id])}
                    if c.flag("canTakeOrder"){Button("Tomar / completar pedido"){assisted=true}}
                }
                if !draft.isEmpty{
                    Section("Solicitud"){OrderRow(order:draft)
                        if draft.str("stage")=="quote"{if let url=locationURL(draft.obj("coords")){Link("Ver ubicación en Google Maps",destination:url)}else{Text("Sin ubicación fija registrada").font(.caption)};TextField("Tarifa de domicilio",text:$quote).keyboardType(.numberPad);ConfirmAction(title:"Enviar cotización",path:"inbox",payload:draftAction("draftQuote",Int(quote) ?? -1)).disabled(Int(quote)==nil)}
                        if draft.str("stage")=="verify_transfer"{
                            if draft.flag("hasProof"){Button("Ver comprobante"){proof=true}}else{Text("Consulta el comprobante en WhatsApp")}
                            ConfirmAction(title:"Verificar transferencia",path:"inbox",payload:draftAction("draftProof","approve"),message:"Confirma que el dinero ingresó realmente al banco.")
                            ConfirmAction(title:"Pedir otro comprobante",path:"inbox",payload:draftAction("draftProof","reject"))
                        }
                    }
                }
                if !active.isEmpty{OrderRow(order:active);OrderActions(order:active);if active.flag("canChangeLocation") && (!active.flag("deliveryCaptureSupported") || ["address","waiting","received","quoted","accepted","extra_proof","extra_review","refund"].contains(active.obj("locationChange").str("state"))){LocationControls(chat:id,order:active)};if active.flag("canModify"){ProductChange(chat:id,order:active)}}
                Section("Mensajes"){ForEach(c.rows("messages").indices,id:\.self){i in let m=c.rows("messages")[i];HStack{if m.str("direction")=="out"{Spacer()};VStack(alignment:.leading,spacing:6){Text(m.str("text"));if let url=locationURL(m.obj("coords")){Link("Abrir ubicación en Maps",destination:url)}}.padding(8).background(m.str("direction")=="out" ? TarsTheme.accent.opacity(0.22):Color.secondary.opacity(0.12)).clipShape(RoundedRectangle(cornerRadius:12));if m.str("direction") != "out"{Spacer()}}}}
                if !c.flag("automated"){Section{TextField("Responder al cliente",text:$message,axis:.vertical).disabled(attempt != nil);Button(attempt==nil ? "Enviar":"Reintentar mismo mensaje"){let text=attempt ?? message.trimmingCharacters(in:.whitespacesAndNewlines);guard !text.isEmpty else{return};attempt=text;Task{if await pos.send("inbox",["action":"reply","id":id,"text":text,"requestId":requestId]){message="";attempt=nil;requestId=UUID().uuidString.lowercased()}}}.disabled(pos.busy||message.isEmpty)}}
            }
        }.scrollContentBackground(.hidden).background(TarsTheme.bg).navigationTitle(c.str("name","Inbox")).navigationBarTitleDisplayMode(.inline).refreshable{await pos.refresh()}.sheet(isPresented:$assisted){Assisted(chat:c)}.sheet(isPresented:$proof){Proof(id:draft.str("id"),physical:false)}
    }
    private func locationURL(_ point:JSON)->URL?{
        guard let lat=(point["lat"] as? NSNumber)?.doubleValue,let lng=(point["lng"] as? NSNumber)?.doubleValue,lat.isFinite,lng.isFinite,abs(lat)<=90,abs(lng)<=180 else{return nil}
        return URL(string:"https://www.google.com/maps/search/?api=1&query=\(lat),\(lng)")
    }
    func draftAction(_ action:String,_ value:Any)->JSON{["action":action,"id":id,"orderId":draft.str("id"),"revision":draft.num("stateRevision"),"value":value]}
}
struct Quantities:View {
    let products:[JSON]
    @Binding var quantities:[Int]
    var body:some View{ForEach(Array(products.indices.filter{$0<512 && (products[$0]["active"] as? Bool ?? true)}),id:\.self){i in Stepper("\(products[i].str("name")) · \(quantities[i])",value:$quantities[i],in:0...30);Text(money(products[i].num("price"))).font(.caption)}}
}
func selectedItems(_ q:[Int])->[JSON]{q.indices.filter{q[$0]>0}.map{["i":$0,"q":q[$0]]}}
struct Assisted:View {
    @EnvironmentObject var pos:POS
    @Environment(\.dismiss) var dismiss
    let chat:JSON
    init(chat:JSON){self.chat=chat}
    @State private var q=Array(repeating:0,count:512)
    @State private var name=""
    @State private var phone=""
    @State private var address=""
    @State private var delivery="pickup"
    @State private var payment="cash"
    @State private var requestId=UUID().uuidString.lowercased()
    var draft:JSON{chat.obj("draftOrder")}
    var body:some View{
        NavigationStack{Form{Quantities(products:pos.dashboard.rows("products"),quantities:$q);TextField("Nombre",text:$name);TextField("Teléfono",text:$phone).keyboardType(.phonePad);Picker("Entrega",selection:$delivery){Text("Recoger").tag("pickup");Text("Domicilio").tag("delivery")};if delivery=="delivery"{TextField("Dirección",text:$address);Text("TARS solicitará ubicación y cotizará antes de confirmar.")};Picker("Pago",selection:$payment){Text("Efectivo").tag("cash");Text("Transferencia").tag("transfer")}
            Button("Enviar solicitud"){Task{if await pos.send("inbox",["action":"takeOrder","id":chat.str("id"),"orderId":draft.str("id"),"expected":draft.str("stage"),"revision":draft.num("stateRevision"),"items":selectedItems(q),"name":name,"phone":phone,"address":address,"delivery":delivery,"fee":0,"payment":payment,"requestId":requestId,"additional":!chat.obj("activeOrder").isEmpty]){dismiss()}}}.disabled(pos.busy||q.allSatisfy{$0==0}||name.isEmpty||phone.isEmpty||(delivery=="delivery"&&address.isEmpty))
        }.navigationTitle("Tomar pedido").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cerrar"){dismiss()}}}.onAppear{name=draft.str("name",chat.str("name"));phone=draft.str("phone");address=draft.str("address");delivery=draft.str("delivery","pickup");payment=draft.str("payment","cash");for item in draft.rows("items"){if let i=pos.dashboard.rows("products").indices.first(where:{index in item["index"] != nil ? index==item.num("index") : pos.dashboard.rows("products")[index].str("name")==item.str("name")}),i<512,(pos.dashboard.rows("products")[i]["active"] as? Bool ?? true){q[i]=min(30,max(0,item.num("qty")))}}}}
    }
}
struct LocationControls:View {
    let chat:String;let order:JSON
    init(chat:String,order:JSON){self.chat=chat;self.order=order}
    @State private var address=""
    @State private var fee=""
    @State private var reference=""
    var change:JSON{order.obj("locationChange")}
    var state:String{change.str("state")}
    func bodyFor(_ action:String,_ extra:JSON=[:])->JSON{var p:JSON=["action":action,"id":chat,"orderId":order.str("id"),"revision":order.num("stateRevision")];for(k,v) in extra{p[k]=v};return p}
    var body:some View{Section("Cambio de domicilio"){
        if ["","address","applied","cancelled"].contains(state){TextField("Nueva dirección",text:$address);ConfirmAction(title:"Solicitar ubicación",path:"inbox",payload:bodyFor("requestLocationChange",["address":address])).disabled(address.count<5)}
        if !state.isEmpty{Text(state);Text(change.str("address"))}
        if let total=change["newTotal"] as? Int{Text("Nuevo total: "+money(total));Text("Diferencia: "+money(change.num("delta")))}
        if let lat=change.obj("coords")["lat"] as? Double,let lng=change.obj("coords")["lng"] as? Double,let url=URL(string:"https://www.google.com/maps?q=\(lat),\(lng)"){Link("Consultar ubicación",destination:url)}
        if state=="received"{if let v=change["suggestedFee"] as? Int{Text("Tarifa sugerida: "+money(v))};TextField("Nueva tarifa",text:$fee).keyboardType(.numberPad);ConfirmAction(title:"Enviar cotización",path:"inbox",payload:bodyFor("quoteLocationChange",["fee":Int(fee) ?? -1,"deliveryConfirmed":true]),message:"Confirma cobertura y tarifa.").disabled(Int(fee)==nil)}
        if ["accepted","extra_review","refund"].contains(state){if state != "accepted"{TextField("Referencia bancaria",text:$reference)};ConfirmAction(title:state=="refund" ? "Registrar devolución y aplicar":"Aplicar cambio",path:"inbox",payload:bodyFor("applyLocationChange",["deliveryConfirmed":true,"bankVerified":state=="extra_review","refundConfirmed":state=="refund","reference":reference]),message:state=="extra_review" ? "Verifica el abono adicional en el banco y el comprobante en WhatsApp.":state=="refund" ? "Realiza primero la devolución real.":"Confirma cobertura y aprobación.").disabled(state != "accepted" && reference.count<3)}
        if state=="extra_review"{ConfirmAction(title:"Pedir otro comprobante",path:"inbox",payload:bodyFor("rejectLocationProof"))}
        if ["address","waiting","received","quoted"].contains(state){ConfirmAction(title:"Descartar cambio",path:"inbox",payload:bodyFor("discardLocationChange"))}
    }}
}
struct ProductChange: View {
    @EnvironmentObject var pos: POS
    let chat: String
    let order: JSON
    @State private var q = Array(repeating:0,count:512)
    @State private var name = ""
    @State private var phone = ""
    @State private var address = ""
    @State private var neighborhood = ""
    @State private var notes = ""
    @State private var latitude = ""
    @State private var longitude = ""
    @State private var fee = "0"
    @State private var received = "0"
    @State private var delivery = "pickup"
    @State private var payment = "cash"
    @State private var reference = ""
    @State private var requestID = UUID().uuidString.lowercased()
    @State private var autoQuote = false
    @State private var quoting = false
    @State private var quoteMessage = ""
    @State private var advancedLocation = false
    @State private var lastCapture = ""
    private var capture: JSON { order.obj("deliveryCapture") }
    private var captureState: String { capture.str("state") }
    private var capturePending: Bool { ["waiting_location","waiting_address","ready"].contains(captureState) }
    private var captureStamp: String { [capture.str("id"),captureState,capture.str("quoteState"),String(capture.num("updated")),capture.str("address"),capture.str("neighborhood")].joined(separator:"|") }

    private var change: JSON { order.obj("change") }
    private var products: [JSON] { pos.dashboard.rows("products") }
    private var subtotal: Int { products.indices.prefix(512).reduce(0){$0+q[$1]*products[$1].num("price")} }
    private var deliveryFee: Int { delivery == "delivery" ? Int(fee) ?? 0 : 0 }
    private var total: Int { subtotal+deliveryFee }
    private var settlement: String { change.obj("settlement").str("kind",change.str("payment")=="transfer" ? "transfer":"none") }
    private var coordinates: JSON? {
        guard let lat=Double(latitude.replacingOccurrences(of:",",with:".")),let lng=Double(longitude.replacingOccurrences(of:",",with:".")),
              lat.isFinite,lng.isFinite,abs(lat)<=90,abs(lng)<=180 else { return nil }
        return ["lat":lat,"lng":lng]
    }

    private var modified: [String] {
        var fields = [String]()
        if order.rows("items").count != q.filter({$0>0}).count ||
            order.rows("items").contains(where:{item in
                guard let index=productIndex(item) else{return true}
                return q[index] != item.num("qty")
            }) { fields.append("productos") }
        for (label,value,original) in [
            ("nombre",name,order.str("name")),("teléfono",phone,order.str("phone")),("entrega",delivery,order.str("delivery")),
            ("pago",payment,order.str("payment")),("observaciones",notes,order.str("notes"))
        ] where value != original { fields.append(label) }
        if delivery=="delivery" {
            if address != order.str("address") { fields.append("dirección") }
            if neighborhood != order.str("neighborhood") { fields.append("barrio") }
            if (coordinates?["lat"] as? Double) != (order.obj("coords")["lat"] as? Double) ||
                (coordinates?["lng"] as? Double) != (order.obj("coords")["lng"] as? Double) { fields.append("ubicación") }
            if deliveryFee != order.num("deliveryFee") || autoQuote { fields.append("tarifa") }
        }
        return fields
    }

    private func productIndex(_ item: JSON) -> Int? {
        products.indices.prefix(512).first { index in item["index"] != nil ? index == item.num("index") : products[index].str("name")==item.str("name") }
    }

    private func payload(_ action: String,_ extra: JSON = [:]) -> JSON {
        ["action":action,"id":chat,"orderId":order.str("id"),"revision":order.num("stateRevision"),"code":change.str("code")]
            .merging(extra) { _,new in new }
    }

    private var proposal: JSON {
        let details: JSON = ["name":name,"phone":phone,"delivery":delivery,"address":address,"neighborhood":neighborhood,
            "notes":notes,"coords":(coordinates as Any?) ?? NSNull(),"fee":Int(fee) ?? 0,"payment":payment,"autoQuote":autoQuote]
        return payload("proposeChange",["items":selectedItems(q),"requestId":requestID,"received":Int(received) ?? -1,"captureId":capturePending ? capture.str("id"):"",
            "kitchenConfirmed":true,"cashUncollected":true,"deliveryConfirmed":true,"details":details])
    }

    var body: some View {
        Section("Modificar pedido") {
            if ["pending","accepted","sending","uncertain"].contains(change.str("state")) {
                Text(change.str("state")+" · "+money(change.num("total")))
                if change.str("state")=="accepted" { settlementControls }
                ConfirmAction(title:"Descartar propuesta",path:"inbox",payload:payload("discardChange",["paymentCleared":true]),
                    message:"Conserva el pedido original y comprueba primero si quedó algún abono del cambio por conciliar.")
            } else { editor }
        }.onAppear { populate(); lastCapture=""; syncCapture() }.onChange(of:captureStamp){_ in syncCapture()}
    }

    private var editor: some View {
        Group {
            Quantities(products:products,quantities:$q)
            ForEach(products.indices.prefix(512).filter { q[$0]>0 && products[$0]["active"] as? Bool == false },id:\.self) { i in
                Text("\(q[i]) × \(products[i].str("name")) · precio original")
            }
            TextField("Nombre del destinatario",text:$name)
            TextField("Teléfono",text:$phone).keyboardType(.phonePad)
            Picker("Entrega",selection:$delivery) { Text("Recoger").tag("pickup"); Text("Domicilio").tag("delivery") }.onChange(of:delivery){v in if v=="delivery" && order.str("delivery")=="pickup" && !capturePending{fee=""}}
            if delivery=="delivery" || capturePending {
                TextField("Dirección",text:$address)
                TextField("Barrio",text:$neighborhood)
                if order.flag("deliveryCaptureSupported") {
                    Button { Task { await pos.send("inbox",payload("requestDeliveryCapture")) } } label: { Label("Solicitar ubicación al cliente",systemImage:"location.circle") }.disabled(capturePending || pos.busy)
                    if capturePending {
                        Label(captureState=="waiting_location" ? "Esperando ubicación por WhatsApp":captureState=="waiting_address" ? "Esperando dirección y barrio":capture.str("quoteState")=="automatic" ? "Ubicación recibida · tarifa sugerida "+money(capture.num("suggestedFee")):capture.str("quoteState")=="calculating" ? "Calculando ruta…":"Datos recibidos · cotización manual",systemImage:captureState=="ready" ? "checkmark.circle":"clock")
                            .foregroundStyle(captureState=="ready" ? Color.green:Color.orange)
                        if capture.str("quoteState")=="automatic",let km=capture["km"] as? Double { Text(String(format:"Distancia: %.1f km",km)).font(.caption) }
                        ConfirmAction(title:"Descartar solicitud de ubicación",path:"inbox",payload:payload("discardDeliveryCapture",["captureId":capture.str("id")]),message:"Se conserva el pedido original.")
                    }
                    if captureState=="cancelled" || captureState=="expired"{Text(captureState=="cancelled" ? "Solicitud descartada":"Solicitud vencida").font(.footnote)}
                }
                if let point=coordinates,let lat=point["lat"] as? Double,let lng=point["lng"] as? Double {
                    if let maps=URL(string:"https://maps.apple.com/?ll=\(lat),\(lng)&q=Entrega"){Link(destination:maps){Label("Ver ubicación en Mapas",systemImage:"map")}}
                    if let google=URL(string:"https://www.google.com/maps/search/?api=1&query=\(lat),\(lng)"){Link("Abrir en Google Maps",destination:google)}
                }
                TextField("Tarifa de domicilio",text:$fee).keyboardType(.numberPad)
                DisclosureGroup("Coordenadas y cotización avanzada",isExpanded:$advancedLocation){
                    TextField("Latitud",text:$latitude).keyboardType(.numbersAndPunctuation)
                    TextField("Longitud",text:$longitude).keyboardType(.numbersAndPunctuation)
                    Toggle("Recalcular ruta al enviar",isOn:$autoQuote)
                    Button("Cotizar con estas coordenadas") { Task { await previewQuote() } }
                        .disabled(coordinates==nil || quoting || pos.busy)
                    if !quoteMessage.isEmpty { Text(quoteMessage).font(.footnote) }
                }
            }
            Picker("Pago",selection:$payment) { Text("Efectivo").tag("cash"); Text("Transferencia").tag("transfer") }
            TextField("Dinero ya recibido (COP)",text:$received).keyboardType(.numberPad)
            TextField("Observaciones",text:$notes,axis:.vertical)
            LabeledContent("Total anterior",value:money(order.num("total")))
            LabeledContent("Nuevo subtotal",value:money(subtotal))
            LabeledContent("Domicilio",value:delivery=="delivery" && (autoQuote || Int(fee)==nil) ? "Pendiente de cotizar":money(deliveryFee))
            LabeledContent("Nuevo total",value:delivery=="delivery" && (autoQuote || Int(fee)==nil) ? "Pendiente":money(total))
            LabeledContent("Diferencia",value:delivery=="delivery" && (autoQuote || Int(fee)==nil) ? "Pendiente":money(total-order.num("total")))
            Text("Campos modificados: "+(modified.isEmpty ? "Ninguno":modified.joined(separator:", "))).font(.footnote)
            ConfirmAction(title:"Enviar propuesta completa",path:"inbox",payload:proposal,
                message:"Verifica disponibilidad, cobertura y dinero ya recibido antes de solicitar aprobación.")
                .disabled(modified.isEmpty || q.allSatisfy{$0==0} || name.count<2 || phone.isEmpty || Int(received)==nil || (capturePending && (captureState != "ready" || capture.str("quoteState")=="calculating" || delivery != "delivery")) ||
                    (delivery=="delivery" && (address.count<5 || (capturePending && neighborhood.trimmingCharacters(in:.whitespacesAndNewlines).count<2) || (!autoQuote && (Int(fee)==nil || (Int(fee) ?? -1)<0)) ||
                    ((!latitude.isEmpty || !longitude.isEmpty || autoQuote) && coordinates==nil))))
        }
    }

    private var settlementControls: some View {
        Group {
            let delta=change.obj("settlement").num("delta")
            if settlement=="none" {
                ConfirmAction(title:"Aplicar cambio",path:"inbox",payload:payload("applyChange",["kitchenConfirmed":true,"cashUncollected":true]))
            } else {
                let transfer=settlement=="transfer", refund=settlement=="refund"
                Text(transfer && !change.flag("proofReceived") ? "Esperando comprobante" : "Importe a conciliar: "+money(abs(delta)))
                TextField("Referencia de conciliación",text:$reference)
                ConfirmAction(title:refund ? "Registrar devolución y aplicar" : "Verificar abono y aplicar",path:"inbox",
                    payload:payload("applyChange",["kitchenConfirmed":true,"cashUncollected":true,"bankVerified":transfer,
                        "refundConfirmed":refund,"cashVerified":settlement=="cash","reference":reference]),
                    message:refund ? "Confirma la devolución ya realizada." : "Confirma el abono recibido antes de aplicar.")
                    .disabled(reference.trimmingCharacters(in:.whitespacesAndNewlines).count<3 || (transfer && !change.flag("proofReceived")))
            }
        }
    }

    private func previewQuote() async {
        guard let point=coordinates else { return }
        quoting=true
        defer { quoting=false }
        do {
            let result=try await pos.request("delivery-simulate",point)
            if result.flag("available") {
                fee=String(result.num("fee"))
                autoQuote=false
                quoteMessage="Tarifa calculada"
            } else { quoteMessage=result.str("message") }
        } catch { quoteMessage=error.localizedDescription }
    }

    private func syncCapture(){
        guard captureStamp != lastCapture else{return};lastCapture=captureStamp
        if capturePending {
            delivery="delivery"
            let point=capture.obj("coords")
            latitude=(point["lat"] as? NSNumber)?.stringValue ?? "";longitude=(point["lng"] as? NSNumber)?.stringValue ?? ""
            if !capture.str("address").isEmpty{address=capture.str("address")};if !capture.str("neighborhood").isEmpty{neighborhood=capture.str("neighborhood")}
            if capture.str("quoteState")=="automatic"{fee=String(capture.num("suggestedFee"))}else if capture.str("quoteState") != "calculating"{fee=""}
            autoQuote=false
        }else if ["cancelled","expired"].contains(captureState){delivery=order.str("delivery","pickup");address=order.str("address");neighborhood=order.str("neighborhood");latitude=(order.obj("coords")["lat"] as? NSNumber)?.stringValue ?? "";longitude=(order.obj("coords")["lng"] as? NSNumber)?.stringValue ?? "";fee=String(order.num("deliveryFee"));autoQuote=false}
    }
    private func populate() {
        name=order.str("name");phone=order.str("phone");address=order.str("address")
        neighborhood=order.str("neighborhood");notes=order.str("notes")
        delivery=order.str("delivery","pickup");payment=order.str("payment","cash")
        fee=String(order.num("deliveryFee"));received=String(order.num("amountReceived"))
        latitude=(order.obj("coords")["lat"] as? NSNumber)?.stringValue ?? ""
        longitude=(order.obj("coords")["lng"] as? NSNumber)?.stringValue ?? ""
        for item in order.rows("items") {
            if let i=productIndex(item) { q[i]=min(30,max(0,item.num("qty"))) }
        }
    }
}
func jpeg(_ data: Data, maxBytes: Int) -> Data? {
    guard !data.isEmpty, data.count <= 32 * 1024 * 1024,
          let source = CGImageSourceCreateWithData(data as CFData, [kCGImageSourceShouldCache: false] as CFDictionary),
          let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceCreateThumbnailWithTransform: true,
            kCGImageSourceThumbnailMaxPixelSize: 1600
          ] as CFDictionary) else { return nil }
    for quality in [0.85, 0.65, 0.45, 0.25] {
        let output = NSMutableData()
        guard let target = CGImageDestinationCreateWithData(output as CFMutableData, UTType.jpeg.identifier as CFString, 1, nil) else {
            return nil
        }
        CGImageDestinationAddImage(target, image, [kCGImageDestinationLossyCompressionQuality: quality] as CFDictionary)
        if CGImageDestinationFinalize(target), output.length <= maxBytes { return output as Data }
    }
    return nil
}

struct Cashier:View {
    @EnvironmentObject var pos:POS
    @State private var q=Array(repeating:0,count:512)
    @State private var payment="cash"
    @State private var cash=""
    @State private var transferAmount=""
    @State private var photo:PhotosPickerItem?=nil
    @State private var bytes:Data?=nil
    @State private var verified=false
    @State private var show=false
    @State private var showRecovery=false

    var products:[JSON]{pos.dashboard.rows("products")}
    var total:Int{products.indices.filter{$0<512 && (products[$0]["active"] as? Bool ?? true)}.reduce(0){$0+q[$1]*products[$1].num("price")}}
    var locked:Bool{pos.pendingSale != nil || !pos.recoveryError.isEmpty || pos.busy}
    var transferred:Int{Int(transferAmount) ?? 0}
    var cashDue:Int{payment=="mixed" ? max(0,total-transferred):total}
    var valid:Bool{pos.connected && !pos.busy && total>0 && (payment=="cash" ? (Int(cash) ?? 0)>=total && (Int(cash) ?? 0)<=99999999 : bytes != nil && verified && (payment != "mixed" || (transferred>0 && transferred<total && (Int(cash) ?? 0)>=cashDue && (Int(cash) ?? 0)<=99999999)))}
    var body:some View{
        ScrollView{
            VStack(alignment:.leading,spacing:16){
                PageHeader(title:"Caja",subtitle:"Punto de venta")
                HStack{TagPill(text:pos.mode=="test" ? "PRUEBAS":"REAL",color:pos.mode=="test" ? TarsTheme.accent:TarsTheme.mint);Spacer();Label(pos.connected ? "Conectado":"Sin conexión",systemImage:pos.connected ? "wifi":"wifi.slash").font(.caption).foregroundStyle(pos.connected ? TarsTheme.mint:.orange)}
                if pos.remote{Text("Piloto aislado · no envía WhatsApp ni imprime recibos reales.").font(.caption).foregroundStyle(TarsTheme.muted)}
                if !pos.recoveryError.isEmpty{EmptyPanel(icon:"exclamationmark.shield",title:"Caja bloqueada",message:pos.recoveryError)}
                if let pending=pos.pendingSale{
                    Panel{VStack(alignment:.leading,spacing:10){
                        Label("Venta pendiente de confirmar",systemImage:"exclamationmark.triangle.fill").foregroundStyle(.orange).font(.headline)
                        Text("Solicitud: "+pending.requestID).font(.caption2)
                        Text("Revisa el historial. Solo puedes reintentar la solicitud original con el mismo servidor, entorno y clave. No se envía automáticamente.").font(.caption)
                        if !pos.canResumeSale{Text("Conecta la configuración original ("+pending.mode.uppercased()+").").font(.caption).foregroundStyle(.orange)}
                        Button("Reintentar solicitud original"){showRecovery=true}.buttonStyle(.borderedProminent).disabled(!pos.canResumeSale)
                    }}
                }
                VStack(alignment:.leading,spacing:6){
                    Text("Total de la venta").font(.subheadline.weight(.semibold))
                    Text(money(total)).font(.system(size:42,weight:.bold,design:.rounded)).monospacedDigit().minimumScaleFactor(0.6).lineLimit(1)
                    Text("\(q.reduce(0,+)) unidades").font(.caption)
                }.frame(maxWidth:.infinity,alignment:.leading).padding(20).foregroundStyle(TarsTheme.ink).background(LinearGradient(colors:[Color(red:0.89,green:0.85,blue:0.99),TarsTheme.accent],startPoint:.topLeading,endPoint:.bottomTrailing),in:RoundedRectangle(cornerRadius:24))
                Text("Productos").font(.title2.bold())
                Button("Vaciar selección"){q=Array(repeating:0,count:512);cash="";transferAmount="";bytes=nil;photo=nil;verified=false}.disabled(locked)
                if !products.contains(where:{$0["active"] as? Bool ?? true}){EmptyPanel(icon:"cart",title:"Catálogo no disponible",message:"Añade productos desde Ajustes → Productos.")}
                ForEach(Array(products.indices.filter{$0<512 && (products[$0]["active"] as? Bool ?? true)}),id:\.self){i in
                    Panel{HStack(spacing:12){
                        Image(systemName:"takeoutbag.and.cup.and.straw.fill").font(.title2).foregroundStyle(TarsTheme.accent).frame(width:44,height:44).background(TarsTheme.accent.opacity(0.10),in:RoundedRectangle(cornerRadius:12))
                        VStack(alignment:.leading,spacing:4){Text(products[i].str("name","Producto")).font(.headline);Text(money(products[i].num("price"))).font(.subheadline).foregroundStyle(TarsTheme.muted)}
                        Spacer()
                        Button{q[i]=max(0,q[i]-1)}label:{Image(systemName:"minus.circle.fill").font(.title2)}.buttonStyle(.plain).disabled(locked||q[i]==0)
                        Text(String(q[i])).font(.headline.monospacedDigit()).frame(minWidth:20)
                        Button{q[i]=min(30,q[i]+1)}label:{Image(systemName:"plus.circle.fill").font(.title2).foregroundStyle(TarsTheme.accent)}.buttonStyle(.plain).disabled(locked||q[i]>=30)
                    }}
                }
                Text("Método de pago").font(.title2.bold())
                HStack(spacing:10){payButton("Efectivo","banknote","cash");payButton("Transferencia","arrow.left.arrow.right","transfer");payButton("Mixto","banknote.fill","mixed")}
                Panel{
                    VStack(alignment:.leading,spacing:12){
                        if payment=="mixed"{TextField("Monto transferido",text:$transferAmount).keyboardType(.numberPad).disabled(locked).onChange(of:transferAmount){_ in verified=false};LabeledContent("Efectivo requerido",value:money(cashDue))}
                        if payment=="cash" || payment=="mixed"{
                            Text("Efectivo recibido").font(.headline)
                            TextField("$ 0",text:$cash).keyboardType(.numberPad).font(.title2.bold()).padding(12).background(TarsTheme.bg,in:RoundedRectangle(cornerRadius:12)).disabled(locked)
                            HStack{ForEach([20000,50000,100000],id:\.self){n in Button(money(n)){cash=String(n)}.font(.caption.weight(.semibold)).buttonStyle(.bordered).disabled(locked)}}
                            HStack{Text("Cambio");Spacer();Text(money(max(0,(Int(cash) ?? 0)-cashDue))).font(.title3.bold()).foregroundStyle(TarsTheme.mint)}
                        }
                        if payment != "cash"{
                            Text("Comprobante").font(.headline)
                            PhotosPicker(bytes==nil ? "Adjuntar imagen":"Cambiar imagen",selection:$photo,matching:.images).disabled(locked)
                            if let bytes=bytes,let image=UIImage(data:bytes){Image(uiImage:image).resizable().scaledToFit().frame(maxHeight:150)}
                            Toggle(pos.mode=="test" ? "Comprobante ficticio verificado":"Confirmé el ingreso en la cuenta bancaria",isOn:$verified).disabled(locked)
                            if pos.mode=="test"{Text("No uses comprobantes ni datos personales reales.").font(.caption).foregroundStyle(TarsTheme.muted)}
                        }
                    }
                }
            }.padding(16)
        }.background(TarsTheme.bg.ignoresSafeArea()).navigationTitle("Caja").navigationBarTitleDisplayMode(.inline)
        .safeAreaInset(edge:.bottom){
            Button{show=true}label:{HStack{Image(systemName:"checkmark.circle.fill");Text(pos.mode=="test" ? "Registrar prueba":"Registrar venta").fontWeight(.bold);Spacer();Text(money(total)).fontWeight(.bold)}.padding(15).foregroundStyle(TarsTheme.ink).background(TarsTheme.accent,in:RoundedRectangle(cornerRadius:16))}
            .buttonStyle(.plain).disabled(!valid||locked).opacity(valid && !locked ? 1:0.45).padding(.horizontal,16).padding(.vertical,8).background(TarsTheme.bg)
        }
        .task(id:photo){guard !locked else{return};verified=false;bytes=nil;if let raw=try? await photo?.loadTransferable(type:Data.self),!Task.isCancelled{
            let converted=await Task.detached(priority:.userInitiated){jpeg(raw,maxBytes:1_400_000)}.value
            if !Task.isCancelled { bytes=converted }
        }}
        .confirmationDialog("Registrar "+money(total),isPresented:$show){
            Button("Confirmar"){
                guard valid,!locked else{return}
                do{
                    try pos.prepareSale(["action":"create","requestId":UUID().uuidString.lowercased(),"items":selectedItems(q),"payment":payment,"transferAmount":payment=="mixed" ? transferred:0,"cash":Int(cash) ?? 0,"photo":bytes?.base64EncodedString() ?? "","verified":payment != "cash" && verified])
                    Task{await submit()}
                }catch{pos.notice=error.localizedDescription}
            }
        }message:{Text(pos.mode=="test" ? "Venta simulada. No se imprimirá un recibo real.":payment != "cash" ? "Confirma el ingreso bancario y el efectivo indicado, si corresponde.":"Confirma el importe recibido.")}
        .confirmationDialog("Reintentar venta original",isPresented:$showRecovery,titleVisibility:.visible){
            Button("Reintentar"){Task{await submit()}}
            Button("Volver",role:.cancel){}
        }message:{Text("Comprueba antes el historial. Se conserva el identificador original; no se solicita una nueva impresión.")}
    }
    func payButton(_ title:String,_ icon:String,_ value:String)->some View{
        Button{payment=value;verified=false}label:{VStack(spacing:8){Image(systemName:icon).font(.title2);Text(title).font(.subheadline.weight(.semibold))}.frame(maxWidth:.infinity).padding(.vertical,15).foregroundStyle(payment==value ? TarsTheme.ink:TarsTheme.muted).background(payment==value ? TarsTheme.accent:TarsTheme.surface,in:RoundedRectangle(cornerRadius:17))}.buttonStyle(.plain).disabled(locked)
    }
    func submit() async {
        if await pos.resumeSale(){q=Array(repeating:0,count:512);cash="";transferAmount="";bytes=nil;photo=nil;verified=false}
    }
}
struct ProofZoomImage:UIViewRepresentable {
    let image:UIImage
    func makeCoordinator()->Coordinator{Coordinator()}
    func makeUIView(context:Context)->UIScrollView{
        let scroll=UIScrollView()
        scroll.backgroundColor = .black
        scroll.minimumZoomScale=1
        scroll.maximumZoomScale=5
        scroll.delegate=context.coordinator
        let view=UIImageView(image:image)
        view.contentMode = .scaleAspectFit
        view.translatesAutoresizingMaskIntoConstraints=false
        scroll.addSubview(view)
        NSLayoutConstraint.activate([view.leadingAnchor.constraint(equalTo:scroll.contentLayoutGuide.leadingAnchor),view.trailingAnchor.constraint(equalTo:scroll.contentLayoutGuide.trailingAnchor),view.topAnchor.constraint(equalTo:scroll.contentLayoutGuide.topAnchor),view.bottomAnchor.constraint(equalTo:scroll.contentLayoutGuide.bottomAnchor),view.widthAnchor.constraint(equalTo:scroll.frameLayoutGuide.widthAnchor),view.heightAnchor.constraint(equalTo:scroll.frameLayoutGuide.heightAnchor)])
        context.coordinator.imageView=view
        let tap=UITapGestureRecognizer(target:context.coordinator,action:#selector(Coordinator.reset(_:)))
        tap.numberOfTapsRequired=2
        scroll.addGestureRecognizer(tap)
        return scroll
    }
    func updateUIView(_ scroll:UIScrollView,context:Context){}
    final class Coordinator:NSObject,UIScrollViewDelegate{
        weak var imageView:UIImageView?
        func viewForZooming(in scrollView:UIScrollView)->UIView?{imageView}
        @objc func reset(_ gesture:UITapGestureRecognizer){(gesture.view as? UIScrollView)?.setZoomScale(1,animated:true)}
    }
}
struct Proof:View{
    @EnvironmentObject var pos:POS
    @Environment(\.dismiss) var dismiss
    let id:String;let physical:Bool
    init(id:String,physical:Bool){self.id=id;self.physical=physical}
    @State private var data:Data?=nil
    @State private var mime=""
    @State private var failure=""
    var body:some View{NavigationStack{Group{if let data=data{if mime=="application/pdf"{PDFPreview(data:data)}else if let image=UIImage(data:data){ProofZoomImage(image:image).ignoresSafeArea(edges:.bottom)}}else if !failure.isEmpty{Text(failure)}else{ProgressView()}}.navigationTitle("Comprobante").toolbar{Button("Cerrar"){dismiss()}}.task{do{let r:JSON;if physical{r=try await pos.request("action",["action":"photo","id":id])}else{r=try await pos.request("payment-proof",nil,[.init(name:"id",value:id)])};mime=physical ? "image/jpeg":r.str("mime");data=Data(base64Encoded:r.str(physical ? "message":"data"));if data==nil{failure="Archivo no disponible"}}catch{failure=error.localizedDescription}}}}
}
struct PDFPreview:UIViewRepresentable{let data:Data;func makeUIView(context:Context)->PDFView{let v=PDFView();v.autoScales=true;v.document=PDFDocument(data:data);return v};func updateUIView(_ v:PDFView,context:Context){}}
struct Settings:View{
    @EnvironmentObject var pos:POS
    @State private var host=""
    @State private var key=""
    @State private var closing=""
    @State private var accessID=""
    @State private var accessSecret=""
    @State private var connectionKind="legacy"
    @State private var fingerprint=""
    @State private var certificate=""
    @State private var tunnelStatus=""
    @State private var probing=false
    var body:some View{Form{
        if pos.connected && pos.dashboard["catalogRevision"] != nil {Section("Catálogo"){NavigationLink("Productos"){CatalogSettings()}}}
        Section("Instalador"){
            if !pos.remote{NavigationLink("Control del servidor"){ServerControlView()}}
            if pos.connected && pos.dashboard["catalogRevision"] != nil{NavigationLink("Configuración del negocio"){BusinessSettingsView()};NavigationLink{IntelligenceSettingsView()}label:{Label("TARS Intelligence",systemImage:"brain.head.profile")}}
            NavigationLink("Configurar un nuevo negocio"){InstallerSetup()}
            Text("iOS administra el servidor Android. No aloja Baileys ni la impresora en segundo plano.").font(.footnote)
        }
        Section("TARS AutoConnect / servidor privado"){
            Picker("Conexión",selection:$connectionKind){Text("AutoConnect / Tailscale").tag("legacy");Text("Cloudflare Access").tag("access");Text("Local HTTPS").tag("private");Text("Datos móviles").tag("mobile")}.disabled(pos.busy)
            TextField(connectionKind=="access" ? "https://dominio-propio":connectionKind=="mobile" ? "URL móvil del negocio de prueba":connectionKind=="private" ? "https://192.168.1.2:8766":"URL workers.dev o IP Tailscale",text:$host).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
            if connectionKind=="private" || connectionKind=="mobile"{
                TextField("Huella SHA-256 del certificado",text:$fingerprint).textInputAutocapitalization(.never).autocorrectionDisabled()
                TextField("Certificado PEM verificado (opcional)",text:$certificate,axis:.vertical).textInputAutocapitalization(.never).autocorrectionDisabled()
                Text(connectionKind=="mobile" ? "Pega la URL móvil de prueba y verifica la huella que muestra Termux.":"En la misma Wi-Fi no necesitas VPN ni correo. En el Android servidor, abre Configuración técnica > Habilitar acceso por Wi-Fi. Copia la URL, huella y clave individual.").font(.caption)
                Button("Probar conexión HTTPS"){Task{await connectPrivate(save:false)}}.disabled(probing || pos.busy)
                if !tunnelStatus.isEmpty{Text(tunnelStatus).font(.footnote)}
            }
            if connectionKind=="access"{
                TextField("Access Client ID",text:$accessID).textInputAutocapitalization(.never).autocorrectionDisabled()
                SecureField("Access Client Secret",text:$accessSecret).textInputAutocapitalization(.never).autocorrectionDisabled()
                Text("Solo un dominio propio protegido con Access y validado por el administrador. No uses workers.dev ni trycloudflare.com.").font(.caption)
            }
            SecureField("Clave piloto o individual",text:$key).textInputAutocapitalization(.never).autocorrectionDisabled()
            Button("Guardar y conectar"){
                if connectionKind=="private" || connectionKind=="mobile"{Task{await connectPrivate(save:true)}}
                else{do{if connectionKind=="access"{try pos.configureAccess(host,key,accessID,accessSecret)}else{try pos.configure(host,key)};key="";accessID="";accessSecret="";Task{await pos.refresh()}}catch{pos.notice=error.localizedDescription}}
            }.disabled(pos.busy || probing)
            Text(pos.connectionStatus).font(.footnote).foregroundStyle(pos.connected ? TarsTheme.mint:TarsTheme.muted)
            if let last=pos.lastConnected{LabeledContent("Última conexión"){Text(last,style:.time)}}
            Button("Buscar servidor"){Task{await pos.searchServer()}}.disabled(pos.busy)
            Button("Desconectar",role:.destructive){pos.disconnect()}.disabled(pos.busy)
        }
        Section("Modo"){Picker("Entorno",selection:Binding(get:{pos.mode},set:{pos.switchMode($0);Task{await pos.refresh()}})){Text("Pruebas").tag("test");if pos.commercialAvailable || pos.mode=="real"{Text("Real").tag("real")}}.disabled(pos.busy)}
        if pos.mode=="real"&&pos.connected{
            Section("Negocio"){let service=pos.dashboard.obj("businessService");ConfirmAction(title:pos.dashboard.flag("enabled") ? "Desactivar bot":"Activar bot",path:"action",payload:["action":"enabled","value":!pos.dashboard.flag("enabled")]);TextField("Mensaje de cierre",text:$closing,axis:.vertical);ConfirmAction(title:service.flag("open") ? "Cerrar negocio":"Abrir negocio",path:"action",payload:["action":"businessService","open":!service.flag("open"),"message":closing.isEmpty ? service.str("message"):closing]);ConfirmAction(title:"Domicilios automáticos",path:"action",payload:["action":"mode","value":"auto"]);ConfirmAction(title:"Domicilios manuales",path:"action",payload:["action":"mode","value":"manual"])}
            NavigationLink("Personal y cargos"){StaffSettings()}
            if pos.dashboard["catalogRevision"] == nil{NavigationLink("Menú y datos de transferencia"){MenuSettings()}}
            NavigationLink("Aviso de emergencia"){EmergencySettings()}
        }
        Section("Notificaciones"){
            Toggle("Avisos con TARS POS abierto",isOn:Binding(get:{pos.alertsEnabled},set:{value in Task{await pos.setAlerts(value)}}))
            Text("Avisos genéricos en modo Real. Con la app suspendida, usa el aviso de emergencia de WhatsApp autorizado.").font(.footnote)
        }
        Section("Versión"){LabeledContent("Compilación",value:Bundle.main.object(forInfoDictionaryKey:"CFBundleVersion") as? String ?? "—")}
        Section("Conexión"){Text(pos.remote ? "AutoConnect verifica el registro y la identidad del túnel. Solo ventas ficticias; sin datos reales ni impresión. La búsqueda se repite con la app abierta." : pos.privateCommercial ? "HTTPS privado: misma Wi-Fi sin VPN; fuera de la red requiere acceso remoto autorizado. Los avisos en segundo plano requieren push." : "La IP privada requiere Tailscale. Los avisos en segundo plano requieren push; conserva el aviso de emergencia por WhatsApp.").font(.footnote)}
    }.scrollContentBackground(.hidden).background(TarsTheme.bg).navigationTitle("Ajustes").navigationBarTitleDisplayMode(.inline).onAppear{host=pos.host;fingerprint=pos.privateFingerprint;connectionKind=AccessProfile.mobileOrigin(pos.host) != nil ? "mobile":pos.privateCommercial ? "private":pos.secureCommercial ? "access":"legacy"}}
    private func connectPrivate(save: Bool) async {
        probing=true
        defer {probing=false}
        let origin=host, apiKey=key, pin=fingerprint, pem=certificate
        do{
            guard let parsed=AccessProfile.privateOrigin(origin),
                  (connectionKind=="mobile") == (AccessProfile.mobileOrigin(parsed) != nil)
            else{throw APIError(message:"La URL no corresponde al tipo de conexión.")}
            let snapshot=try await pos.probePrivate(origin,apiKey,pin,pem)
            guard host==origin,key==apiKey,fingerprint==pin,certificate==pem else{return}
            let tunnel=snapshot.obj("tunnel")
            let connector=tunnel.str("connector"), edge=tunnel.str("edge")
            let detail=edge=="connected" ? "conectado al borde" : edge=="disconnected" ? "sin conexión al borde" :
                connector=="running" ? "proceso en ejecución" : connector=="stopped" ? "detenido" : "no confirmado"
            tunnelStatus="Supervisor verificado · API "+(snapshot.flag("api") ? "activa":"detenida")+(connectionKind=="mobile" ? " · Datos móviles verificados":" · Cloudflare "+detail)
            if save{
                try pos.configurePrivate(origin,apiKey,pin,pem)
                key="";certificate="";fingerprint=pos.privateFingerprint
                await pos.refresh()
            }
        }catch{tunnelStatus=error.localizedDescription}
    }
}
struct MenuSettings:View{
    @EnvironmentObject var pos:POS
    @State private var config:JSON=[:]
    @State private var fields:[String:String]=[:]
    @State private var enabled=true
    @State private var photo:PhotosPickerItem?=nil
    @State private var image:Data?=nil
    @State private var imageChanged=false
    @State private var menuMode="text"
    @State private var menuText=""
    let keys=["welcome","deliveryQuestion","delivery","pickup","farewell","transferInfo"]
    let labels=["Bienvenida","Tipo de entrega","Domicilio","Recogida","Despedida","Datos de transferencia"]
    var body:some View{Form{if config.isEmpty{ProgressView()}else{
        Toggle("Enviar menú automático",isOn:$enabled)
        if config["menuMode"] != nil{Picker("Formato",selection:$menuMode){Text("Solo texto").tag("text");Text("Texto e imagen").tag("both");Text("Solo imagen").tag("image")};Section("Texto del menú (vacío = catálogo automático)"){TextEditor(text:$menuText).frame(minHeight:85)}}
        Section("Vista previa de WhatsApp"){
            if menuMode != "text",let image,let ui=UIImage(data:image){Image(uiImage:ui).resizable().scaledToFit().frame(maxHeight:240)}
            if menuMode != "image" || image==nil{
                Text(menuText.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty ? config.str("catalogText","Catálogo automático"):menuText)
            }else{Text("Si la imagen falla se enviará texto.").font(.caption)}
        }
        PhotosPicker("Seleccionar o cambiar imagen",selection:$photo,matching:.images)
        Button("Eliminar imagen",role:.destructive){image=nil;imageChanged=true;menuMode="text"}.disabled(image==nil)
        ForEach(keys.indices,id:\.self){i in Section(labels[i]){TextEditor(text:Binding(get:{fields[keys[i]] ?? ""},set:{fields[keys[i]]=$0})).frame(minHeight:85)}}
        Button("Guardar"){var payload:JSON=["revision":config.num("revision"),"enabled":enabled];for(k,v)in fields{payload[k]=v};if config["menuMode"] != nil{payload["menuMode"]=menuMode;payload["menuText"]=menuText};if imageChanged{payload["image"]=image?.base64EncodedString() as Any? ?? NSNull()};Task{if await pos.send("whatsapp-menu",payload){await load()}}}.disabled(pos.busy || (config["menuMode"] != nil && menuMode != "text" && image == nil))
    }}.navigationTitle("Menú automático").task{await load()}.task(id:photo){if let raw=try? await photo?.loadTransferable(type:Data.self),!Task.isCancelled{
            let converted=await Task.detached(priority:.userInitiated){jpeg(raw,maxBytes:1_000_000)}.value
            if let converted,!Task.isCancelled{image=converted;imageChanged=true}
        }}}
    func load() async{do{let c=try await pos.request("whatsapp-menu");config=c;enabled=c.flag("enabled");fields=Dictionary(uniqueKeysWithValues:keys.map{($0,c.str($0))});image=Data(base64Encoded:c.str("image"));menuMode=c.str("menuMode","text");menuText=c.str("menuText");imageChanged=false}catch{pos.notice=error.localizedDescription}}
}
struct EmergencySettings:View{
    @EnvironmentObject var pos:POS
    @State private var enabled=false
    @State private var wait=60
    @State private var configured=false
    @State private var loaded=false
    var body:some View{Form{Toggle("Aviso al WhatsApp autorizado",isOn:$enabled);Stepper("Espera: \(wait) s",value:$wait,in:60...3600,step:30);Text(configured ? "Destinatario autorizado":"Configura el destinatario privado en Termux.");ConfirmAction(title:"Guardar aviso",path:"emergency-alert",payload:["enabled":enabled,"waitSeconds":wait]).disabled(!loaded||(enabled && !configured))}.navigationTitle("Emergencia").task{do{let r=try await pos.request("emergency-alert");enabled=r.flag("enabled");wait=r.num("waitSeconds");configured=r.flag("configured");loaded=true}catch{pos.notice=error.localizedDescription}}}
}

struct StaffSettings:View{
    @EnvironmentObject var pos:POS
    @State private var staffID=""
    @State private var role="cajero"
    private let roles=[("admin","Administrador"),("cajero","Caja"),("cocina","Cocina"),("domiciliario","Domiciliario")]
    private var allowed:Bool{!pos.remote && pos.mode=="real" && pos.connected && pos.dashboard.str("deployment")=="commercial"}
    private var normalized:String{
        let s=staffID.trimmingCharacters(in:.whitespacesAndNewlines)
        return s.contains("@") ? s : s+"@s.whatsapp.net"
    }
    private var valid:Bool{normalized.range(of:"^[0-9]{5,20}@(s\\.whatsapp\\.net|lid)$",options:.regularExpression) != nil}
    var body:some View{
        Form{
            if allowed{
                Section("Personal registrado"){
                    let staff=pos.dashboard.rows("staff").filter{!$0.str("id").isEmpty && $0.str("id") != "owner"}
                    if staff.isEmpty{Text("No hay personal adicional registrado.")}
                    ForEach(staff.map{$0.str("id")},id:\.self){id in
                        let member=staff.first{$0.str("id")==id} ?? [:]
                        VStack(alignment:.leading,spacing:8){
                            Text(id).font(.subheadline)
                            Text(roles.first{$0.0==member.str("role")}?.1 ?? member.str("role","Sin cargo")).font(.caption).foregroundStyle(TarsTheme.muted)
                            Button("Editar cargo"){staffID=id;role=roles.contains{$0.0==member.str("role")} ? member.str("role"):"cajero"}
                            ConfirmAction(title:"Retirar acceso de personal",path:"action",payload:["action":"staff","staff":id,"value":"remove"],message:"Retira el cargo de WhatsApp. No revoca por sí solo las claves individuales de la API.")
                        }
                    }
                }
                Section("Agregar o actualizar"){
                    TextField("Número internacional sin + o JID",text:$staffID).textInputAutocapitalization(.never).autocorrectionDisabled()
                    Picker("Cargo",selection:$role){ForEach(roles.indices,id:\.self){i in Text(roles[i].1).tag(roles[i].0)}}
                    ConfirmAction(title:"Guardar cargo",path:"action",payload:["action":"staff","staff":normalized,"value":role],message:"Confirma el número y el cargo. Los permisos se aplican en el servidor.").disabled(!valid)
                }
            }else{Text("Disponible solo con el servidor comercial privado conectado en modo REAL.")}
        }.navigationTitle("Personal y cargos").refreshable{await pos.refresh()}
    }
}
