import SwiftUI
import PhotosUI
import PDFKit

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
            NavigationStack {Home()}.tabItem{Label("Inicio",systemImage:"house")}.tag(0)
            NavigationStack {Orders()}.tabItem{Label("Pedidos",systemImage:"list.clipboard")}.tag(1)
            NavigationStack {Inbox()}.tabItem{Label("Inbox",systemImage:"bubble.left.and.bubble.right")}.tag(2)
            NavigationStack {Cashier()}.tabItem{Label("Caja",systemImage:"cart")}.tag(3)
            NavigationStack {Settings()}.tabItem{Label("Ajustes",systemImage:"gearshape")}.tag(4)
        }
        .tint(.mint)
        .task(id:phase){guard phase == .active else{return};while !Task.isCancelled {await pos.refresh();try? await Task.sleep(nanoseconds:5_000_000_000)}}
        .alert("TARS POS",isPresented:Binding(get:{!pos.notice.isEmpty},set:{if !$0{pos.notice=""}})){Button("Aceptar"){pos.notice=""}} message:{Text(pos.notice)}
    }
}
struct Home: View {
    @EnvironmentObject var pos:POS
    var body: some View {
        List {
            Section {Label(pos.connected ? "Servidor conectado":"Sin conexión",systemImage:pos.connected ? "checkmark.circle.fill":"wifi.slash");Text(pos.mode=="real" ? "PRODUCCIÓN":"MODO PRUEBAS").font(.caption.bold());Text(pos.dashboard.flag("online") ? "WhatsApp conectado":"WhatsApp no disponible")}
            Section("Ventas de hoy"){Text(money(pos.dashboard.num("sales"))).font(.largeTitle.bold());LabeledContent("Pedidos",value:String(pos.dashboard.num("salesCount")));LabeledContent("WhatsApp",value:money(pos.dashboard.num("whatsappSales")));LabeledContent("Punto físico",value:money(pos.dashboard.num("posSales")));LabeledContent("Efectivo",value:money(pos.dashboard.num("cashSales")));LabeledContent("Transferencia",value:money(pos.dashboard.num("transferSales")))}
            Section("Operación"){ForEach(["pending","preparing","dispatched"],id:\.self){k in LabeledContent(["pending":"Pendientes","preparing":"Preparando","dispatched":"Despachados"][k]!,value:String(pos.dashboard.obj("stateCounts").num(k)))};LabeledContent("Conversaciones",value:String(pos.chats.count))}
        }.navigationTitle("TARS POS").refreshable{await pos.refresh()}
    }
}
struct OrderRow: View {
    let order:JSON
    var body:some View{VStack(alignment:.leading,spacing:5){HStack{Text(order.str("id").hasPrefix("d-") ? "Solicitud":"#"+order.str("id")).font(.headline);Spacer();Text(money(order.num("total"))).bold()};Text(order.str("name"));Text(order.str("status")).font(.caption).foregroundStyle(.secondary);if order.flag("locationChangePending"){Label("Cambio de domicilio pendiente",systemImage:"exclamationmark.triangle").font(.caption).foregroundStyle(.orange)}}}
}
struct Orders:View {
    @EnvironmentObject var pos:POS
    var body:some View{
        List{
            Picker("Filtro",selection:$pos.filter){Text("Solicitudes").tag("requests");Text("Activos").tag("active");Text("Cocina").tag("kitchen");Text("Finalizados").tag("finished");Text("Todos").tag("all")}.onChange(of:pos.filter){_ in Task{await pos.refresh()}}
            ForEach(pos.orders.indices,id:\.self){i in NavigationLink{OrderDetail(id:pos.orders[i].str("id"))}label:{OrderRow(order:pos.orders[i])}}
            if pos.nextOffset != nil{Button("Cargar más"){Task{await pos.more()}}}
        }.navigationTitle("Pedidos").refreshable{await pos.refresh()}
    }
}
struct OrderDetail:View {
    @EnvironmentObject var pos:POS
    let id:String
    @State private var proof=false
    var order:JSON{pos.orders.first{$0.str("id")==id} ?? [:]}
    var chat:JSON?{pos.chats.first{$0.obj("draftOrder").str("id")==id || $0.obj("activeOrder").str("id")==id}}
    var body:some View{
        List{
            if order.isEmpty{Text("Actualiza la lista de pedidos.")}
            else {
                OrderRow(order:order)
                Section("Productos"){ForEach(order.rows("items").indices,id:\.self){i in let item=order.rows("items")[i];Text("\(item.num("qty")) × \(item.str("name"))")};LabeledContent("Domicilio",value:money(order.num("deliveryFee")));Text(order.str("address"));Text(order.str("phone"));Text(order.str("payment"))}
                if let c=chat{NavigationLink("Abrir conversación"){Chat(id:c.str("id"))}}
                if order.flag("hasProof")||order.flag("hasPhoto"){Button("Ver comprobante"){proof=true}}
                if order.str("stage")=="confirmed"{OrderActions(order:order)}
            }
        }.navigationTitle("Detalle").sheet(isPresented:$proof){Proof(id:id,physical:order.flag("hasPhoto"))}
    }
}
struct ConfirmAction:View {
    @EnvironmentObject var pos:POS
    let title:String;let path:String;let payload:JSON
    var message="Confirma esta operación en el servidor."
    @State private var showing=false
    var body:some View{Button(title){showing=true}.disabled(pos.busy).confirmationDialog(title,isPresented:$showing,titleVisibility:.visible){Button("Confirmar"){Task{await pos.send(path,payload)}};Button("Volver",role:.cancel){}}message:{Text(message)}}
}
struct OrderActions:View {
    @EnvironmentObject var pos:POS
    let order:JSON
    var state:String{order.str("fulfillment")}
    var body:some View {
        Section("Estado"){
            ForEach(["pending","preparing","dispatched","delivered"],id:\.self){v in
                if (state=="pending"&&v=="preparing")||(state=="preparing"&&["pending","dispatched"].contains(v))||(state=="dispatched"&&v=="delivered"){
                    ConfirmAction(title:["pending":"Pendiente","preparing":"Preparar","dispatched":order.str("delivery")=="pickup" ? "Listo para recoger":"Despachar","delivered":order.str("delivery")=="pickup" ? "Recogido":"Entregado"][v]!,path:"action",payload:payload("state",v)).disabled(order.flag("locationChangePending")&&v=="dispatched")
                }
            }
            if ["pending","preparing"].contains(state)&&order.str("payment")=="cash" && !order.flag("locationChangePending") && (order.str("source") != "pos" || pos.mode=="test"){ConfirmAction(title:"Cancelar pedido",path:"action",payload:payload("state","cancelled"))}
            ConfirmAction(title:"Reimprimir copia",path:"action",payload:payload("reprint",""),message:"Comprueba antes que no exista un envío de impresión incierto.")
        }
    }
    func payload(_ action:String,_ value:String)->JSON{["action":action,"id":order.str("id"),"expected":state,"revision":order.num("stateRevision"),"value":value]}
}
struct Inbox:View {
    @EnvironmentObject var pos:POS
    var body:some View{
        List{ForEach(pos.chats.indices,id:\.self){i in let c=pos.chats[i];NavigationLink{Chat(id:c.str("id"))}label:{VStack(alignment:.leading){Text(c.str("name")).font(.headline);Text(c.obj("draftOrder").str("status",c.flag("automated") ? "Atención automática":"Atención humana")).font(.caption);Text(c.rows("messages").last?.str("text") ?? "").lineLimit(2).foregroundStyle(.secondary)}}}}.navigationTitle("Inbox").refreshable{await pos.refresh()}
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
                        if draft.str("stage")=="quote"{TextField("Tarifa de domicilio",text:$quote).keyboardType(.numberPad);ConfirmAction(title:"Enviar cotización",path:"inbox",payload:draftAction("draftQuote",Int(quote) ?? -1)).disabled(Int(quote)==nil)}
                        if draft.str("stage")=="verify_transfer"{
                            if draft.flag("hasProof"){Button("Ver comprobante"){proof=true}}else{Text("Consulta el comprobante en WhatsApp")}
                            ConfirmAction(title:"Verificar transferencia",path:"inbox",payload:draftAction("draftProof","approve"),message:"Confirma que el dinero ingresó realmente al banco.")
                            ConfirmAction(title:"Pedir otro comprobante",path:"inbox",payload:draftAction("draftProof","reject"))
                        }
                    }
                }
                if !active.isEmpty{OrderRow(order:active);OrderActions(order:active);if active.flag("canChangeLocation"){LocationControls(chat:id,order:active)};if active.flag("canModify"){ProductChange(chat:id,order:active)}}
                Section("Mensajes"){ForEach(c.rows("messages").indices,id:\.self){i in let m=c.rows("messages")[i];HStack{if m.str("direction")=="out"{Spacer()};Text(m.str("text")).padding(8).background(m.str("direction")=="out" ? Color.mint.opacity(0.22):Color.secondary.opacity(0.12)).clipShape(RoundedRectangle(cornerRadius:12));if m.str("direction") != "out"{Spacer()}}}}
                if !c.flag("automated"){Section{TextField("Responder al cliente",text:$message,axis:.vertical).disabled(attempt != nil);Button(attempt==nil ? "Enviar":"Reintentar mismo mensaje"){let text=attempt ?? message.trimmingCharacters(in:.whitespacesAndNewlines);guard !text.isEmpty else{return};attempt=text;Task{if await pos.send("inbox",["action":"reply","id":id,"text":text,"requestId":requestId]){message="";attempt=nil;requestId=UUID().uuidString.lowercased()}}}.disabled(pos.busy||message.isEmpty)}}
            }
        }.navigationTitle(c.str("name","Inbox")).refreshable{await pos.refresh()}.sheet(isPresented:$assisted){Assisted(chat:c)}.sheet(isPresented:$proof){Proof(id:draft.str("id"),physical:false)}
    }
    func draftAction(_ action:String,_ value:Any)->JSON{["action":action,"id":id,"orderId":draft.str("id"),"revision":draft.num("stateRevision"),"value":value]}
}
struct Quantities:View {
    let products:[JSON]
    @Binding var quantities:[Int]
    var body:some View{ForEach(0..<min(3,products.count),id:\.self){i in Stepper("\(products[i].str("name")) · \(quantities[i])",value:$quantities[i],in:0...30);Text(money(products[i].num("price"))).font(.caption)}}
}
func selectedItems(_ q:[Int])->[JSON]{q.indices.filter{q[$0]>0}.map{["i":$0,"q":q[$0]]}}
struct Assisted:View {
    @EnvironmentObject var pos:POS
    @Environment(\.dismiss) var dismiss
    let chat:JSON
    init(chat:JSON){self.chat=chat}
    @State private var q=[0,0,0]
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
        }.navigationTitle("Tomar pedido").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cerrar"){dismiss()}}}.onAppear{name=draft.str("name",chat.str("name"));phone=draft.str("phone");address=draft.str("address");delivery=draft.str("delivery","pickup");payment=draft.str("payment","cash");for item in draft.rows("items"){if let i=pos.dashboard.rows("products").firstIndex(where:{$0.str("name")==item.str("name")}),i<3{q[i]=min(30,max(0,item.num("qty")))}}}}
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
struct ProductChange:View {
    @EnvironmentObject var pos:POS
    let chat:String;let order:JSON
    @State private var q=[0,0,0]
    var change:JSON{order.obj("change")}
    func payload(_ action:String,_ extra:JSON=[:])->JSON{var p:JSON=["action":action,"id":chat,"orderId":order.str("id"),"revision":order.num("stateRevision"),"code":change.str("code")];for(k,v)in extra{p[k]=v};return p}
    var body:some View{Section("Modificar productos"){
        if ["pending","accepted","sending","uncertain"].contains(change.str("state")){Text(change.str("state"));if change.str("state")=="accepted"{ConfirmAction(title:"Aplicar cambio",path:"inbox",payload:payload("applyChange",["kitchenConfirmed":true,"cashUncollected":true]),message:"Confirma que cocina acepta el cambio y no se ha cobrado.")};ConfirmAction(title:"Descartar propuesta",path:"inbox",payload:payload("discardChange"))}
        else{Quantities(products:pos.dashboard.rows("products"),quantities:$q);ConfirmAction(title:"Proponer cambio",path:"inbox",payload:payload("proposeChange",["items":selectedItems(q),"requestId":UUID().uuidString.lowercased(),"kitchenConfirmed":true,"cashUncollected":true]),message:"Confirma que cocina puede realizar los cambios y que no se ha cobrado.").disabled(q.allSatisfy{$0==0})}
    }}
}
func jpeg(_ data:Data,maxBytes:Int)->Data?{
    guard let image=UIImage(data:data),image.size.width>0,image.size.height>0 else{return nil}
    let factor=min(1,1600/max(image.size.width,image.size.height))
    let format=UIGraphicsImageRendererFormat();format.scale=1
    let size=CGSize(width:max(1,image.size.width*factor),height:max(1,image.size.height*factor))
    let scaled=UIGraphicsImageRenderer(size:size,format:format).image{_ in image.draw(in:CGRect(origin:.zero,size:size))}
    for quality in [0.85,0.65,0.45,0.25]{if let bytes=scaled.jpegData(compressionQuality:quality),bytes.count<=maxBytes{return bytes}}
    return nil
}
struct Cashier:View{
    @EnvironmentObject var pos:POS
    @State private var q=[0,0,0]
    @State private var payment="cash"
    @State private var cash=""
    @State private var photo:PhotosPickerItem?=nil
    @State private var bytes:Data?=nil
    @State private var requestId=UUID().uuidString.lowercased()
    @State private var show=false
    var total:Int{let p=pos.dashboard.rows("products");return (0..<min(3,p.count)).reduce(0){$0+q[$1]*p[$1].num("price")}}
    var body:some View{Form{
        Quantities(products:pos.dashboard.rows("products"),quantities:$q)
        Text(money(total)).font(.title.bold())
        Picker("Pago",selection:$payment){Text("Efectivo").tag("cash");Text("Transferencia").tag("transfer")}
        if payment=="cash"{TextField("Efectivo recibido",text:$cash).keyboardType(.numberPad);Text("Cambio: "+money(max(0,(Int(cash) ?? 0)-total)))}
        else{PhotosPicker(bytes==nil ? "Seleccionar comprobante":"Cambiar comprobante",selection:$photo,matching:.images);if let bytes=bytes,let image=UIImage(data:bytes){Image(uiImage:image).resizable().scaledToFit().frame(maxHeight:140)}}
        Button("Registrar venta"){show=true}.disabled(pos.busy||total<=0||(payment=="cash"&&(Int(cash) ?? 0)<total)||(payment=="transfer"&&bytes==nil))
    }.navigationTitle("Caja").task(id:photo){if let raw=try? await photo?.loadTransferable(type:Data.self){bytes=jpeg(raw,maxBytes:1_400_000)}}
    .confirmationDialog("Registrar "+money(total),isPresented:$show){Button("Confirmar"){Task{if await pos.send("action",["action":"create","requestId":requestId,"items":selectedItems(q),"payment":payment,"cash":Int(cash) ?? 0,"photo":bytes?.base64EncodedString() ?? "","verified":payment=="transfer"]){q=[0,0,0];cash="";bytes=nil;photo=nil;requestId=UUID().uuidString.lowercased()}}}}message:{Text(payment=="transfer" ? "Confirma el ingreso bancario real y el comprobante.":"Confirma el importe recibido.")}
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
    var body:some View{NavigationStack{Group{if let data=data{if mime=="application/pdf"{PDFPreview(data:data)}else if let image=UIImage(data:data){ScrollView([.horizontal,.vertical]){Image(uiImage:image).resizable().scaledToFit().frame(width:650)}}}else if !failure.isEmpty{Text(failure)}else{ProgressView()}}.navigationTitle("Comprobante").toolbar{Button("Cerrar"){dismiss()}}.task{do{let r:JSON;if physical{r=try await pos.request("action",["action":"photo","id":id])}else{r=try await pos.request("payment-proof",nil,[.init(name:"id",value:id)])};mime=physical ? "image/jpeg":r.str("mime");data=Data(base64Encoded:r.str(physical ? "message":"data"));if data==nil{failure="Archivo no disponible"}}catch{failure=error.localizedDescription}}}}
}
struct PDFPreview:UIViewRepresentable{let data:Data;func makeUIView(context:Context)->PDFView{let v=PDFView();v.autoScales=true;v.document=PDFDocument(data:data);return v};func updateUIView(_ v:PDFView,context:Context){}}
struct Settings:View{
    @EnvironmentObject var pos:POS
    @State private var host=""
    @State private var key=""
    @State private var closing=""
    var body:some View{Form{
        Section("Servidor privado"){TextField("IP Tailscale 100.x.x.x",text:$host).keyboardType(.decimalPad).autocorrectionDisabled();SecureField("Clave individual",text:$key).textInputAutocapitalization(.never).autocorrectionDisabled();Button("Guardar y conectar"){do{try pos.configure(host,key);key="";Task{await pos.refresh()}}catch{pos.notice=error.localizedDescription}};Button("Desconectar",role:.destructive){pos.disconnect()}}
        Section("Modo"){Picker("Entorno",selection:Binding(get:{pos.mode},set:{pos.switchMode($0);Task{await pos.refresh()}})){Text("Pruebas").tag("test");Text("Real").tag("real")}.disabled(pos.busy)}
        if pos.mode=="real"&&pos.connected{
            Section("Negocio"){let service=pos.dashboard.obj("businessService");ConfirmAction(title:pos.dashboard.flag("enabled") ? "Desactivar bot":"Activar bot",path:"action",payload:["action":"enabled","value":!pos.dashboard.flag("enabled")]);TextField("Mensaje de cierre",text:$closing,axis:.vertical);ConfirmAction(title:service.flag("open") ? "Cerrar negocio":"Abrir negocio",path:"action",payload:["action":"businessService","open":!service.flag("open"),"message":closing.isEmpty ? service.str("message"):closing]);ConfirmAction(title:"Domicilios automáticos",path:"action",payload:["action":"mode","value":"auto"]);ConfirmAction(title:"Domicilios manuales",path:"action",payload:["action":"mode","value":"manual"])}
            NavigationLink("Menú y datos de transferencia"){MenuSettings()}
            NavigationLink("Aviso de emergencia"){EmergencySettings()}
        }
        Section("Conexión"){Text("Mantén Tailscale activo en ambos teléfonos. Los avisos en segundo plano requieren un sistema push aún no incorporado; conserva el aviso de emergencia por WhatsApp.").font(.footnote)}
    }.navigationTitle("Ajustes").onAppear{host=pos.host}}
}
struct MenuSettings:View{
    @EnvironmentObject var pos:POS
    @State private var config:JSON=[:]
    @State private var fields:[String:String]=[:]
    @State private var enabled=true
    @State private var photo:PhotosPickerItem?=nil
    @State private var image:Data?=nil
    @State private var imageChanged=false
    let keys=["welcome","deliveryQuestion","delivery","pickup","farewell","transferInfo"]
    let labels=["Bienvenida","Tipo de entrega","Domicilio","Recogida","Despedida","Datos de transferencia"]
    var body:some View{Form{if config.isEmpty{ProgressView()}else{
        Toggle("Enviar menú automático",isOn:$enabled)
        if let image=image,let ui=UIImage(data:image){Image(uiImage:ui).resizable().scaledToFit().frame(maxHeight:240)}
        PhotosPicker("Cambiar imagen",selection:$photo,matching:.images);Button("Eliminar imagen",role:.destructive){image=nil;imageChanged=true}
        ForEach(keys.indices,id:\.self){i in Section(labels[i]){TextEditor(text:Binding(get:{fields[keys[i]] ?? ""},set:{fields[keys[i]]=$0})).frame(minHeight:85)}}
        Button("Guardar"){var payload:JSON=["revision":config.num("revision"),"enabled":enabled];for(k,v)in fields{payload[k]=v};if imageChanged{payload["image"]=image?.base64EncodedString() as Any? ?? NSNull()};Task{if await pos.send("whatsapp-menu",payload){await load()}}}.disabled(pos.busy)
    }}.navigationTitle("Menú automático").task{await load()}.task(id:photo){if let raw=try? await photo?.loadTransferable(type:Data.self),let data=jpeg(raw,maxBytes:1_000_000){image=data;imageChanged=true}}}
    func load() async{do{let c=try await pos.request("whatsapp-menu");config=c;enabled=c.flag("enabled");fields=Dictionary(uniqueKeysWithValues:keys.map{($0,c.str($0))});image=Data(base64Encoded:c.str("image"));imageChanged=false}catch{pos.notice=error.localizedDescription}}
}
struct EmergencySettings:View{
    @EnvironmentObject var pos:POS
    @State private var enabled=false
    @State private var wait=60
    @State private var configured=false
    @State private var loaded=false
    var body:some View{Form{Toggle("Aviso al WhatsApp autorizado",isOn:$enabled);Stepper("Espera: \(wait) s",value:$wait,in:60...3600,step:30);Text(configured ? "Destinatario autorizado":"Configura el destinatario privado en Termux.");ConfirmAction(title:"Guardar aviso",path:"emergency-alert",payload:["enabled":enabled,"waitSeconds":wait]).disabled(!loaded||(enabled && !configured))}.navigationTitle("Emergencia").task{do{let r=try await pos.request("emergency-alert");enabled=r.flag("enabled");wait=r.num("waitSeconds");configured=r.flag("configured");loaded=true}catch{pos.notice=error.localizedDescription}}}
}
