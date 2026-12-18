import SwiftUI

func petSexLabel(_ code: String) -> String {
    switch code {
    case "M": return "Macho"
    case "F": return "Hembra"
    default: return "Sin indicar"
    }
}
import PhotosUI
import UIKit

struct PetManagementView: View {
    @EnvironmentObject var pos: POS
    @Environment(\.dismiss) private var dismiss
    @State private var showIncome = false
    let cashier: Bool
    let intakeMode:String
    init(cashier:Bool, initialService:JSON=[:],intakeMode:String=""){self.cashier=cashier;self.intakeMode=intakeMode;let paid = !(initialService["payment"] as? JSON ?? [:]).isEmpty;_selectedService=State(initialValue:paid ? [:]:initialService);_paidDelivery=State(initialValue:paid ? initialService:[:])}
    @State private var data: JSON = [:]
    @State private var query = ""
    @State private var page=0
    @State private var searchGeneration=UUID()
    @State private var shiftExpanded=false
    @State private var incomeExpanded=true
    @State private var movementsExpanded=false
    @State private var error = ""
    @State private var busy = false
    @State private var edit = ""
    @State private var target: JSON = [:]
    @State private var ownerID = ""
    @State private var name = ""
    @State private var phone = ""
    @State private var breed = ""
    @State private var size = ""
    @State private var notes = ""
    @State private var allergies = ""
    @State private var days = "30"
    @State private var amount = ""
    @State private var transfer = "0"
    @State private var confirmed = false
    @State private var service = ""
    @State private var requestID = ""
    @State private var history: JSON = [:]
    @State private var showHistory = false
    private struct EditorPresentation: Identifiable { let id = UUID(); let action: String }
    @State private var editorPresentation: EditorPresentation?
    @State private var cart:[String:Int]=[:]
    @State private var selectedService:JSON=[:]
    @State private var payment="cash"
    @State private var tender=""
    @State private var bank=""
    @State private var bankVerified=false
    @State private var proof:Data?
    @State private var pickedProof:PhotosPickerItem?
    @State private var showCamera=false
    @State private var capturingDelivery=false
    @State private var deliveryPhoto:Data?
    @State private var paidDelivery:JSON=[:]
    @State private var species="unknown"
    @State private var sex="unknown"
    @State private var clientPhotos:[String:UIImage]=[:]
    @State private var reminderPet:JSON=[:]
    @State private var showReminder=false
    @State private var manualDate=Date()
    @State private var manualSlots:[String]=[]
    @State private var manualHour=""
    @State private var viewingProof:UIImage?
    @State private var showProof=false
    @State private var saleMessage=""
    @State private var fetching=false
    private var pendingSale:Bool{pos.pendingSale != nil || !pos.recoveryError.isEmpty}
    @State private var saleID=UUID().uuidString
    @State private var showPay=false
    @State private var stock=""
    @State private var productActive=true
    @State private var showProducts=false
    private var products:[JSON]{data.rows("products")}
    private var total:Int{selectedService.num("price")+products.reduce(0){$0+$1.num("price")*(cart[$1.str("id")] ?? 0)}}
    private var transferred:Int{payment=="transfer" ? total:payment=="mixed" ? (Int(bank) ?? 0):0}
    private var cashDue:Int{max(0,total-transferred)}
    private var validSale:Bool{!busy && !pendingSale && !data.obj("current").isEmpty && (total>0 || !selectedService.isEmpty) && transferred>=0 && transferred<=total && (payment != "mixed" || (transferred>0 && transferred<total)) && (payment=="transfer" || (Int(tender) ?? 0)>=cashDue) && (transferred==0 || (data.obj("capabilities").flag("paymentProof") && bankVerified && proof != nil)) && (selectedService.isEmpty || (data.obj("capabilities").flag("deliveryPhoto") && deliveryPhoto != nil))}
    private func cop(_ n:Int)->String { "$ "+String(n).replacingOccurrences(of:"(?<=\\d)(?=(\\d{3})+$)",with:".",options:.regularExpression) }
    private func date(_ n:Int)->String {
        guard n>0 else{return "Sin visita registrada"}
        let f=DateFormatter();f.locale=Locale(identifier:"es_CO");f.timeZone=TimeZone(identifier:"America/Bogota");f.dateFormat="dd/MM/yyyy"
        return f.string(from:Date(timeIntervalSince1970:Double(n)/1000))
    }
    private var connectionScope:String {
        "\(pos.configurationID)-\(pos.mode)-\(pos.connected)"
    }
    var body: some View {
        NavigationStack { managementPresentation }
    }
    private var managementPresentation: some View {
        managementSheets
            .confirmationDialog("Recordar nueva cita a "+reminderPet.str("name"),isPresented:$showReminder){Button("Enviar por WhatsApp"){Task{await sendReminder()}};Button("Cancelar",role:.cancel){}}message:{Text("Se recomienda agendar un nuevo servicio. Se enviará solo si corresponde según su última visita.")}
            .confirmationDialog("Registrar "+cop(total),isPresented:$showPay){
                Button("Confirmar"){createSale()}
                Button("Cancelar",role:.cancel){}
            }message:{Text("Confirma el efectivo recibido y la transferencia verificada, si corresponde.")}
    }
    private var managementSheets: some View {
        managementTasks
            .sheet(item:$editorPresentation){presentation in editor(action:presentation.action)}
            .sheet(isPresented:$showHistory){historyView}
            .sheet(isPresented:$showProducts){productList}
            .sheet(isPresented:$showCamera){
                PetProofCamera{raw in showCamera=false;if let raw{if capturingDelivery{deliveryPhoto=jpeg(raw,maxBytes:180000);if deliveryPhoto==nil{error="No se pudo preparar la foto final"}}else{captureProof(raw)}}}
            }
            .sheet(isPresented:$showProof){proofPreview}
            .sheet(isPresented:$showIncome){NavigationStack{ScrollView{dailyIncome.padding(16)}.background(TarsTheme.bg.ignoresSafeArea()).navigationTitle("Ingresos y estadísticas").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cerrar"){showIncome=false}}}}}
    }
    private var managementTasks: some View {
        managementContent
            .navigationTitle(cashier ? "Caja":intakeMode.isEmpty ? "Clientes":intakeMode)
            .toolbar {
                ToolbarItem(placement:.cancellationAction){Button("Cerrar"){dismiss()}}
                ToolbarItem(placement:.primaryAction){if cashier{Button{incomeExpanded=true;showIncome=true}label:{Image(systemName:"chart.bar")}.accessibilityLabel("Ingresos y estadísticas");Button("Actualizar"){Task{await load()}}.disabled(busy)}else{Button{begin("saveOwner")}label:{Image(systemName:"person.badge.plus").font(.title3)}.accessibilityLabel("Nuevo cliente")}}
            }
            .task(id:connectionScope){clientPhotos.removeAll();await pollManagement()}
            .task(id:query+"|"+String(page)){guard !cashier else{return};try? await Task.sleep(nanoseconds:300_000_000);guard !Task.isCancelled else{return};await load()}
            .onChange(of:query){_ in page=0}
            .task(id:pickedProof){await importProof()}
            .onChange(of:total){_ in bankVerified=false;proof=nil;pickedProof=nil}
            .onChange(of:selectedService.str("id")){_ in deliveryPhoto=nil;paidDelivery=[:]}
            .refreshable{await load()}
    }
    @ViewBuilder private var managementContent: some View {
        if cashier{cashContent}
        else{ScrollView{VStack(alignment:.leading,spacing:12){if !error.isEmpty{Text(error).foregroundStyle(.orange)};if busy{ProgressView()};clientSections}.padding(16)}.background(TarsTheme.bg.ignoresSafeArea())}
    }
    private var cashContent: some View {
        ScrollView {
            VStack(alignment:.leading,spacing:16){
                if !error.isEmpty{Text(error).foregroundStyle(.orange)}
                if data.isEmpty && (busy || fetching){ProgressView()}
                if !saleMessage.isEmpty{Label(saleMessage,systemImage:"checkmark.circle.fill").font(.subheadline.bold()).foregroundStyle(TarsTheme.mint)}
                cashSections
            }.padding(16)
        }.background(TarsTheme.bg.ignoresSafeArea())
    }
    private var proofPreview: some View {
        NavigationStack {
            ScrollView{if let image=viewingProof{Image(uiImage:image).resizable().scaledToFit().padding()}}
                .navigationTitle("Comprobante")
                .toolbar{ToolbarItem(placement:.cancellationAction){Button("Cerrar"){showProof=false}}}
        }
    }
    private func pollManagement() async {
        guard pos.connected else{return}
        await load()
        while cashier && !Task.isCancelled{
            do{try await Task.sleep(nanoseconds:8_000_000_000)}catch{return}
            await load(silent:true)
        }
    }
    private func importProof() async {
        guard let item=pickedProof else{return}
        if let raw=try? await item.loadTransferable(type:Data.self),!Task.isCancelled{captureProof(raw)}
    }
    @ViewBuilder private var cashSections:some View {
        let current=data.obj("current")
        saleHero
        if pendingSale{
            Panel{VStack(alignment:.leading,spacing:10){Text("Venta pendiente de confirmar").foregroundStyle(.orange).font(.headline);Text(pos.recoveryError.isEmpty ? "Reintenta la solicitud original con el mismo servidor y modo para no duplicar ventas.":pos.recoveryError).font(.caption);Button("Reintentar venta original"){Task{await submitPending()}}.disabled(busy || !pos.canResumeSale)}}
        }else{
            Text("Servicios pendientes (\(data.num("dueCount")))").font(.title2.bold())
            if !selectedService.isEmpty{Button("Quitar "+selectedService.str("pet")+" del carrito"){selectedService=[:];deliveryPhoto=nil}}
            ForEach(Array(data.rows("due").enumerated()),id:\.offset){entry in
                let a=entry.element
                Panel{HStack{VStack(alignment:.leading){Text(a.str("pet")+" · "+a.str("service")).font(.headline);Text(cop(a.num("price"))).foregroundStyle(TarsTheme.muted)};Spacer();Button(selectedService.str("id")==a.str("id") ? "Seleccionado":"Agregar"){selectedService=a;deliveryPhoto=nil;paidDelivery=[:]}.buttonStyle(.bordered)}}
            }
            deliveryPanel
            paidDeliveryPanel
            HStack{Text("Productos").font(.title2.bold());Spacer();Button("Gestionar"){showProducts=true}}
            if products.isEmpty{Text("Añade tu primer producto al catálogo.").foregroundStyle(TarsTheme.muted)}
            ForEach(Array(products.filter{$0["active"] as? Bool ?? true}.enumerated()),id:\.offset){entry in
                let p=entry.element,id=p.str("id"),q=cart[p.str("id")] ?? 0
                Panel{HStack(spacing:12){
                    Image(systemName:"shippingbox").font(.title2).foregroundStyle(TarsTheme.accent).frame(width:40,height:40)
                    VStack(alignment:.leading,spacing:4){Text(p.str("name")).font(.headline);Text(cop(p.num("price"))).foregroundStyle(TarsTheme.muted);Text("Stock: \(p.num("stock"))").font(.caption)}
                    Spacer();Button{cart[id]=max(0,q-1)}label:{Image(systemName:"minus.circle.fill").font(.title2)}.disabled(q==0)
                    Text(String(q)).font(.headline.monospacedDigit());Button{cart[id]=q+1}label:{Image(systemName:"plus.circle.fill").font(.title2)}.disabled(q>=min(1000,p.num("stock")))
                }.buttonStyle(.plain)}
            }
            Button("Vaciar selección"){cart=[:];selectedService=[:]}
            paymentPanel
            Button{showPay=true}label:{HStack{Image(systemName:"checkmark.circle.fill");Text("Registrar venta");Spacer();Text(cop(total))}.font(.headline).padding(15).foregroundStyle(TarsTheme.ink).background(TarsTheme.accent,in:RoundedRectangle(cornerRadius:16))}.buttonStyle(.plain).disabled(!validSale).opacity(validSale ? 1:0.45)
        }
        Panel{VStack(alignment:.leading,spacing:10){
            Button{withAnimation(.easeInOut(duration:0.2)){shiftExpanded.toggle()}}label:{HStack{VStack(alignment:.leading,spacing:4){Label(current.isEmpty ? "Caja cerrada":"Caja abierta",systemImage:current.isEmpty ? "lock":"lock.open").font(.headline);if !current.isEmpty && !shiftExpanded{Text("Ventas del turno · "+cop(current.num("total"))).font(.caption).foregroundStyle(TarsTheme.muted)}};Spacer();Image(systemName:shiftExpanded ? "chevron.up":"chevron.down")}}.buttonStyle(.plain)
            if current.isEmpty{Button("Abrir caja"){begin("openCash")}.buttonStyle(.borderedProminent)}
            else if shiftExpanded{
                LabeledContent("Ventas del turno",value:cop(current.num("total")))
                LabeledContent("Base inicial",value:cop(current.num("opening")))
                LabeledContent("Efectivo",value:cop(current.num("cash")))
                LabeledContent("Transferencias",value:cop(current.num("transfer")))
                LabeledContent("Efectivo esperado",value:cop(current.num("expectedCash")))
                Button("Cerrar caja"){begin("closeCash",current)}.disabled(pendingSale)
            }
        }}
        Button{withAnimation(.easeInOut(duration:0.2)){movementsExpanded.toggle()}}label:{HStack{Text("Movimientos del turno").font(.headline);Spacer();Text(String(current.num("count"))).foregroundStyle(TarsTheme.muted);Image(systemName:movementsExpanded ? "chevron.up":"chevron.down")}}.buttonStyle(.plain)
        if movementsExpanded{ForEach(Array(current.rows("sales").enumerated()),id:\.offset){entry in
            let a=entry.element
            Panel{VStack(alignment:.leading,spacing:6){Text(a.str("service")+" · "+a.str("pet")).font(.headline);Text(cop(a.num("total")));Text("Efectivo "+cop(a.num("cash"))+" · Transferencia "+cop(a.num("transfer"))).font(.caption);if !a.str("proofDigest").isEmpty{Button{Task{await loadProof(a.str("id"))}}label:{Label("Ver comprobante",systemImage:"doc.viewfinder")}.font(.caption)};ForEach(Array(a.rows("items").enumerated()),id:\.offset){row in Text("\(row.element.num("quantity")) × "+row.element.str("name")).font(.caption)}}}
        }
        }
        Text("Últimos cierres").font(.headline)
        ForEach(Array(data.rows("shifts").enumerated()),id:\.offset){row in
            let sh=row.element
            if sh.num("closed")>0{Panel{Text(date(sh.num("closed"))+" · Ventas "+cop(sh.num("total"))+" · Diferencia "+cop(sh.num("difference")))}}
        }
    }
    private var saleHero:some View{
        VStack(alignment:.leading,spacing:10){
            Text("Total de la venta").font(.subheadline.weight(.semibold)).foregroundStyle(TarsTheme.muted)
            HStack(alignment:.lastTextBaseline){Text(cop(total)).font(.system(size:38,weight:.bold,design:.rounded)).monospacedDigit().minimumScaleFactor(0.5).lineLimit(1);Spacer(minLength:6);Text("\(cart.values.reduce(0,+)) productos"+(selectedService.isEmpty ? "":" · 1 servicio")).font(.caption).foregroundStyle(TarsTheme.muted)}
            HStack(spacing:7){payButton("Efectivo","banknote","cash");payButton("Transferencia","arrow.left.arrow.right","transfer");payButton("Mixto","wallet.pass","mixed")}.disabled(pendingSale)
        }.padding(16).frame(maxWidth:.infinity,alignment:.leading).background(TarsTheme.surface,in:RoundedRectangle(cornerRadius:22))
    }
    private var dailyIncome:some View{
        let day=data.obj("daily"),total=day.num("total")
        return Panel{VStack(alignment:.leading,spacing:14){
            Button{withAnimation(.easeInOut(duration:0.2)){incomeExpanded.toggle()}}label:{HStack{Text("Ingresos del día").font(.subheadline);Spacer();Image(systemName:incomeExpanded ? "chevron.up":"chevron.down")}.foregroundStyle(TarsTheme.muted)}.buttonStyle(.plain)
            Text(cop(total)).font(.system(size:40,weight:.bold)).monospacedDigit().minimumScaleFactor(0.5).lineLimit(1)
            incomeBreakdown("Método de pago",total,[("Efectivo",day.num("cash"),TarsTheme.accent),("Transferencia",day.num("transfer"),TarsTheme.mint)])
            if incomeExpanded{Divider()}
            incomeBreakdown("Origen del ingreso",total,[("Servicios",day.num("services"),Color(red:0.99,green:0.92,blue:0.59)),("Productos",day.num("products"),Color(red:0.58,green:0.76,blue:0.99))])
        }}
    }
    private func incomeBreakdown(_ title:String,_ total:Int,_ entries:[(String,Int,Color)])->some View{
        VStack(alignment:.leading,spacing:9){
            Text(title).font(.caption.weight(.semibold)).foregroundStyle(TarsTheme.muted)
            GeometryReader{geo in HStack(spacing:3){ForEach(entries.indices,id:\.self){i in
                if entries[i].1>0 && total>0{RoundedRectangle(cornerRadius:4).fill(entries[i].2).frame(width:max(0,(geo.size.width-3)*CGFloat(entries[i].1)/CGFloat(total)))}
            }}.frame(maxWidth:.infinity,alignment:.leading).background(Color.white.opacity(0.08),in:RoundedRectangle(cornerRadius:4))}.frame(height:12)
            if incomeExpanded{ForEach(entries.indices,id:\.self){i in
                HStack{Circle().fill(entries[i].2).frame(width:8,height:8);Text(entries[i].0);Spacer();Text(cop(entries[i].1)).monospacedDigit();Text(total>0 ? String(format:"%.1f%%",Double(entries[i].1)*100/Double(total)):"0%").font(.caption).foregroundStyle(TarsTheme.muted)}
                    .font(.subheadline)
            }}else{HStack{ForEach(entries.indices,id:\.self){i in HStack(spacing:5){Circle().fill(entries[i].2).frame(width:7,height:7);Text(entries[i].0).font(.caption)};if i==0{Spacer()}}}}
        }
    }
    @ViewBuilder private var deliveryPanel:some View{
        if !selectedService.isEmpty{
            Panel{VStack(alignment:.leading,spacing:9){
                Text("Entrega · "+selectedService.str("pet")).font(.headline)
                Text("Toma una foto final antes de registrar el cobro. Se guardará en Clientes.").font(.caption).foregroundStyle(TarsTheme.muted)
                if let bytes=deliveryPhoto,let image=UIImage(data:bytes){Image(uiImage:image).resizable().scaledToFit().frame(maxHeight:130)}
                Button{capturingDelivery=true;showCamera=true}label:{Label(deliveryPhoto==nil ? "Tomar foto final":"Repetir foto final",systemImage:"camera")}.buttonStyle(.bordered).disabled(!UIImagePickerController.isSourceTypeAvailable(.camera))
            }}
        }
    }
    @ViewBuilder private var paidDeliveryPanel:some View{
        if !data.rows("paidDue").isEmpty && selectedService.isEmpty{
            Panel{VStack(alignment:.leading,spacing:8){
                Text("Pagadas · pendientes de entrega").font(.headline)
                ForEach(Array(data.rows("paidDue").enumerated()),id:\.offset){entry in
                    Button(entry.element.str("pet")+" · Finalizar entrega"){paidDelivery=entry.element;deliveryPhoto=nil}
                }
                if !paidDelivery.isEmpty{
                    Button{capturingDelivery=true;showCamera=true}label:{Label("Foto final de "+paidDelivery.str("pet"),systemImage:"camera")}.disabled(!UIImagePickerController.isSourceTypeAvailable(.camera))
                    if let bytes=deliveryPhoto,let image=UIImage(data:bytes){Image(uiImage:image).resizable().scaledToFit().frame(maxHeight:130);Button("Confirmar entrega sin volver a cobrar"){Task{await finishPaid()}}.disabled(busy)}
                }
            }}
        }
    }
    private func finishPaid()async{
        guard !busy,let photo=deliveryPhoto else{return}
        busy=true
        do{_ = try await pos.request("pet-agenda",["action":"finishDelivery","id":paidDelivery.str("id"),"deliveryPhoto":photo.base64EncodedString()]);paidDelivery=[:];deliveryPhoto=nil;busy=false;await load()}catch{busy=false;self.error=error.localizedDescription}
    }
    private var paymentPanel: some View {
        Panel{VStack(alignment:.leading,spacing:12){
                if payment=="mixed"{TextField("Monto transferido",text:$bank).keyboardType(.numberPad).onChange(of:bank){_ in bankVerified=false;proof=nil;pickedProof=nil};LabeledContent("Efectivo requerido",value:cop(cashDue))}
                if payment != "transfer"{TextField("Efectivo recibido",text:$tender).keyboardType(.numberPad);HStack{ForEach([20000,50000,100000],id:\.self){n in Button(cop(n)){tender=String(n)}.font(.caption).buttonStyle(.bordered)}};LabeledContent("Cambio",value:cop(max(0,(Int(tender) ?? 0)-cashDue)))}
                if payment != "cash"{
                    Text("Comprobante de transferencia").font(.headline)
                    if !data.obj("capabilities").flag("paymentProof"){Text("Actualiza el servidor PET para guardar comprobantes de pago.").font(.caption).foregroundStyle(.orange)}
                    HStack{
                        Button{capturingDelivery=false;showCamera=true}label:{Label(proof==nil ? "Tomar foto":"Repetir foto",systemImage:"camera")}.buttonStyle(.bordered).disabled(!UIImagePickerController.isSourceTypeAvailable(.camera))
                        PhotosPicker(selection:$pickedProof,matching:.images){Label("Galería",systemImage:"photo.on.rectangle")}.buttonStyle(.bordered)
                    }
                    if let proof,let image=UIImage(data:proof){Image(uiImage:image).resizable().scaledToFit().frame(maxHeight:160);Button("Eliminar comprobante",role:.destructive){self.proof=nil;pickedProof=nil;bankVerified=false}}
                    Toggle("Confirmé el ingreso en la cuenta bancaria",isOn:$bankVerified)
                    Text("La foto se conserva con la venta. Verifica el abono antes de registrar.").font(.caption).foregroundStyle(TarsTheme.muted)
                }
            }}
    }
    private func payButton(_ title:String,_ icon:String,_ value:String)->some View{
        Button{if payment != value{payment=value;bankVerified=false;proof=nil;pickedProof=nil}}label:{VStack(spacing:8){Image(systemName:icon).font(.title2);Text(title).font(.caption.bold()).minimumScaleFactor(0.7)}.frame(maxWidth:.infinity).padding(.vertical,10).foregroundStyle(payment==value ? TarsTheme.ink:TarsTheme.muted).background(payment==value ? TarsTheme.accent:TarsTheme.bg,in:RoundedRectangle(cornerRadius:14))}.buttonStyle(.plain)
    }
    private func createSale(){
        guard validSale else{return}
        let items:[JSON]=products.compactMap{p in let q=cart[p.str("id")] ?? 0;return q>0 ? ["id":p.str("id"),"quantity":q,"price":p.num("price")]:nil}
        let payload:JSON=["action":selectedService.isEmpty ? "productSale":"checkout","id":selectedService.str("id"),"requestId":saleID,"shiftId":data.obj("current").str("id"),"items":items,"cash":cashDue,"transfer":transferred,"transferConfirmed":transferred==0 || bankVerified,"proofRequired":true,"proof":payment=="cash" ? "":proof?.base64EncodedString() ?? "","deliver": !selectedService.isEmpty,"deliveryPhoto":deliveryPhoto?.base64EncodedString() ?? ""]
        do{try pos.prepareSale(payload);Task{await submitPending()}}catch{self.error=error.localizedDescription}
    }
    private func submitPending()async{
        guard !busy,pos.canResumeSale else{return};busy=true
        let success=await pos.resumeSale();busy=false
        if success{cart=[:];selectedService=[:];saleID=UUID().uuidString;tender="";bank="";bankVerified=false;proof=nil;pickedProof=nil;payment="cash";error="";deliveryPhoto=nil;saleMessage="Operación registrada. Puedes realizar otra.";await load()}else{error=pos.notice}
    }
    private var productList:some View{
        NavigationStack{List{Button("Añadir producto"){showProducts=false;begin("saveProduct")};ForEach(Array(products.enumerated()),id:\.offset){entry in let p=entry.element;Button{showProducts=false;begin("saveProduct",p)}label:{VStack(alignment:.leading){Text(p.str("name"));Text(cop(p.num("price"))+" · Stock "+String(p.num("stock"))).font(.caption)}}}}.navigationTitle("Productos").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cerrar"){showProducts=false}}}}
    }
    @ViewBuilder private var clientSections:some View {
        Panel{VStack(alignment:.leading,spacing:8){
            HStack{Image(systemName:"magnifyingglass").foregroundStyle(TarsTheme.muted);TextField("Nombre, teléfono o mascota",text:$query);if !query.isEmpty{Button{query=""}label:{Image(systemName:"xmark.circle.fill")}}}.padding(12).background(TarsTheme.bg,in:RoundedRectangle(cornerRadius:14))
            Text("Clientes encontrados: \(data.num("ownerCount"))").font(.caption).foregroundStyle(TarsTheme.muted)
        }}
        ForEach(Array(data.rows("owners").enumerated()),id:\.offset){row in
            let o=row.element
            if o.rows("pets").isEmpty{Panel{HStack{Text(o.str("name"));Spacer();Button("Agregar mascota"){ownerID=o.str("uid");begin("savePet")};Button{begin("saveOwner",o)}label:{Image(systemName:"ellipsis.circle")}}}}
            ForEach(Array(o.rows("pets").enumerated()),id:\.offset){item in
                clientCard(o,item.element)
            }
        }
        HStack{Button{page=max(0,page-1)}label:{Image(systemName:"chevron.left").frame(width:40,height:40)}.disabled(page==0);Spacer();Text("Página "+String(data.num("offset")/10+1)+" de "+String(max(1,(data.num("ownerCount")+9)/10))).font(.caption);Spacer();Button{page+=1}label:{Image(systemName:"chevron.right").frame(width:40,height:40)}.disabled(!data.flag("hasMore"))}.foregroundStyle(TarsTheme.accent)
    }
    private func relativeVisit(_ at:Int)->String{
        guard at>0 else{return "Sin servicio registrado"}
        let d=max(0,Int((Date().timeIntervalSince1970-Double(at)/1000)/86400))
        return d==0 ? "Hoy":d<30 ? "Hace \(d) "+(d==1 ? "día":"días"):"Hace \(d/30) "+(d/30==1 ? "mes":"meses")
    }
    private func clientCard(_ o:JSON,_ p:JSON)->some View{
        let digest=p.str("finalPhotoDigest"),due=p.num("lastVisit")>0 && Date().timeIntervalSince1970-Double(p.num("lastVisit"))/1000 >= Double(max(7,p.num("intervalDays")==0 ? 30:p.num("intervalDays")))*86400
        return Panel{VStack(alignment:.leading,spacing:12){
            HStack(alignment:.center,spacing:12){
                ZStack{RoundedRectangle(cornerRadius:16).fill(TarsTheme.accent.opacity(0.13));if let photo=clientPhotos[digest]{Image(uiImage:photo).resizable().scaledToFill()}else{Image(systemName:"pawprint.fill").font(.largeTitle).foregroundStyle(TarsTheme.accent)}}.frame(width:98,height:112).clipShape(RoundedRectangle(cornerRadius:16))
                VStack(alignment:.leading,spacing:6){Text(p.str("name")).font(.title2.bold());Text([p.str("breed"),petSexLabel(p.str("sex"))].filter{ !$0.isEmpty }.joined(separator:" · ")).font(.subheadline).foregroundStyle(TarsTheme.muted);Text(o.str("name")).font(.subheadline);Text(relativeVisit(p.num("lastVisit"))).font(.caption.weight(.semibold)).foregroundStyle(due ? .orange:TarsTheme.mint)}
                Spacer(minLength:0)
                Menu{Button("Ver historial"){Task{await getHistory(p)}};Button("Editar mascota"){ownerID=o.str("uid");begin("savePet",p)};Button("Editar cliente"){begin("saveOwner",o)};Button("Agregar mascota"){ownerID=o.str("uid");begin("savePet")};Button("Registrar servicio realizado"){begin("recordService",p)}}label:{Image(systemName:"ellipsis.circle").font(.system(size:26)).frame(width:44,height:44)}.accessibilityLabel("Acciones")
            }
            Button{begin("walkIn",p)}label:{Label("Atención inmediata",systemImage:"pawprint")}.buttonStyle(.bordered)
            Button{begin(intakeMode=="Atención inmediata" ? "walkIn":"manualAppointment",p)}label:{Label(intakeMode=="Atención inmediata" ? "Iniciar atención":"Agendar cita",systemImage:"calendar.badge.plus").font(.subheadline.bold()).frame(maxWidth:.infinity).padding(.vertical,11).foregroundStyle(TarsTheme.ink).background(TarsTheme.accent,in:Capsule())}.buttonStyle(.plain)
            if due{Button{reminderPet=p;showReminder=true}label:{Label("Recordar por WhatsApp",systemImage:"paperplane")}.buttonStyle(.bordered)}
        }}.task(id:connectionScope+digest){if !digest.isEmpty && clientPhotos[digest]==nil{await fetchClientPhoto(p,digest)}}
    }
    private func fetchClientPhoto(_ p:JSON,_ digest:String)async{
        let context=connectionScope
        do{let value=try await pos.request("pet-agenda",["action":"petFinalPhoto","petUid":p.str("uid")]);guard !Task.isCancelled,context==connectionScope,let bytes=Data(base64Encoded:value.str("image")),let image=UIImage(data:bytes) else{return};if clientPhotos.count>32{clientPhotos.removeAll()};clientPhotos[digest]=image}catch{}
    }
    private func sendReminder()async{
        guard !busy else{return};busy=true
        do{let r=try await pos.request("pet-agenda",["action":"returnReminder","petUid":reminderPet.str("uid"),"requestId":UUID().uuidString]);error=r.str("message")}catch{self.error=error.localizedDescription};busy=false
    }
    private func begin(_ action:String,_ row:JSON=[:]){
        edit=action;target=row;name=row.str("name");phone=row.str("phone");breed=row.str("breed");size=row.str("size");notes=row.str("notes");allergies=row.str("allergies")
        sex=["M","F"].contains(row.str("sex")) ? row.str("sex"):"unknown"
        days=row.num("intervalDays")>0 ? String(row.num("intervalDays")):"30";species=["cat","dog"].contains(row.str("species")) ? row.str("species"):"unknown";manualDate=Date();manualSlots=[];manualHour=""
        amount=action=="checkout" ? String(row.num("price")):action=="openCash" ? "0":""
        if action=="saveProduct"{amount=row.isEmpty ? "":String(row.num("price"));stock=row.isEmpty ? "0":String(row.num("stock"));productActive=row["active"] as? Bool ?? true}
        transfer="0";confirmed=false;service=data.rows("services").first?.str("name") ?? "";requestID=UUID().uuidString;editorPresentation=EditorPresentation(action:action)
    }
    private func editor(action:String)->some View{
        NavigationStack{
            Form{
                if action=="saveProduct"{TextField("Nombre del producto",text:$name);TextField("Precio COP",text:$amount).keyboardType(.numberPad);TextField("Stock",text:$stock).keyboardType(.numberPad);Toggle("Disponible para venta",isOn:$productActive)}
                if action=="saveOwner"{TextField("Nombre",text:$name);TextField("Teléfono",text:$phone).keyboardType(.phonePad);TextField("Notas",text:$notes)}
                if action=="savePet"{TextField("Nombre mascota",text:$name);Picker("Especie",selection:$species){Text("Perro").tag("dog");Text("Gato").tag("cat");Text("Sin indicar").tag("unknown")};TextField("Raza",text:$breed);TextField("Tamaño",text:$size);TextField("Notas",text:$notes);TextField("Alergias",text:$allergies);TextField("Frecuencia en días",text:$days).keyboardType(.numberPad)}
                if action=="recordService" || action=="manualAppointment" || action=="walkIn"{Picker("Servicio",selection:$service){ForEach(data.rows("services").map{$0.str("name")},id:\.self){Text($0).tag($0)}}.onChange(of:service){_ in manualSlots=[];manualHour=""};TextField("Precio COP",text:$amount).keyboardType(.numberPad);TextField("Observaciones",text:$notes)}
                if ["savePet","recordService","manualAppointment","walkIn"].contains(action){Picker("Sexo de la mascota",selection:$sex){Text("Sin indicar").tag("unknown");Text("Macho").tag("M");Text("Hembra").tag("F")}}
                if action=="manualAppointment"{
                    DatePicker("Fecha",selection:$manualDate,in:Date()...,displayedComponents:.date).onChange(of:manualDate){_ in manualSlots=[];manualHour=""}
                    Button("Consultar cupos"){Task{await findManualSlots()}}
                    Picker("Horario",selection:$manualHour){Text("Seleccionar").tag("");ForEach(manualSlots,id:\.self){Text($0).tag($0)}}
                }
                if action=="openCash" || action=="closeCash"{TextField(action=="openCash" ? "Base inicial COP":"Efectivo contado COP",text:$amount).keyboardType(.numberPad)}
                if action=="checkout"{Text("Total "+cop(target.num("price")));TextField("Efectivo COP",text:$amount).keyboardType(.numberPad);TextField("Transferencia COP",text:$transfer).keyboardType(.numberPad);Toggle("Verifiqué la transferencia si aplica",isOn:$confirmed)}
                if !error.isEmpty{Text(error).foregroundStyle(.orange)}
                Button("Guardar"){Task{await save(action)}}.disabled(busy || (action=="saveOwner" && (name.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty || phone.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty)) || (action=="manualAppointment" && manualHour.isEmpty))
            }.navigationTitle("Registrar").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cancelar"){editorPresentation=nil}.disabled(busy)}}
        }
    }
    private var historyView:some View {
        NavigationStack {List{
            let p=history.obj("pet")
            Section(p.str("name")){Text("Sexo: "+petSexLabel(p.str("sex")));Text("Última visita: "+date(p.num("lastVisit")));Text("Próxima sugerida: "+p.str("nextSuggested"))}
            Section("Servicios"){ForEach(Array(history.rows("history").enumerated()),id:\.offset){row in
                let a=row.element
                VStack(alignment:.leading){Text(a.str("date")+" · "+a.str("service"));Text(petSexLabel(a.str("sex"))).font(.caption);Text(cop(a.num("price"))+(a.obj("payment").isEmpty ? " · Sin cobro":" · Pagado")).font(.caption)}
            }}
        }.navigationTitle("Historial").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cerrar"){showHistory=false}}}}
    }
    private func captureProof(_ raw:Data){
        guard let image=jpeg(raw,maxBytes:480000) else{error="No se pudo preparar la foto del comprobante";return}
        proof=image;bankVerified=false;error=""
    }
    private func loadProof(_ id:String)async{
        do{let result=try await pos.request("pet-agenda",["action":"saleProof","saleId":id]);guard let bytes=Data(base64Encoded:result.str("image")),let image=UIImage(data:bytes) else{throw APIError(message:"Comprobante inválido")};viewingProof=image;showProof=true}catch{self.error=error.localizedDescription}
    }
    private func load(silent:Bool=false)async{
        guard !busy else{return}
        if cashier && fetching{return}
        let ticket=UUID();searchGeneration=ticket;fetching=true
        defer{if searchGeneration==ticket{fetching=false}}
        let context=pos.configurationID,mode=pos.mode,search=query,requested=page
        do{
            let value=try await pos.request("pet-agenda",["action":"management","query":search,"offset":cashier ? 0:requested*10,"limit":cashier ? 100:10,"revision":data.str("revision")])
            guard !Task.isCancelled,searchGeneration==ticket,context==pos.configurationID,mode==pos.mode,search==query,requested==page else{return}
            if !value.flag("unchanged"){data=value}
            if !silent{error=""}
        }catch{if !Task.isCancelled && searchGeneration==ticket && !silent{self.error=error.localizedDescription}}
    }
    private func getHistory(_ p:JSON)async{
        guard !busy else{return};busy=true;defer{busy=false}
        do {history=try await pos.request("pet-agenda",["action":"petHistory","petUid":p.str("uid")]);showHistory=true;error=""}catch{self.error=error.localizedDescription}
    }
    private var manualDateKey:String{let f=DateFormatter();f.timeZone=TimeZone(identifier:"America/Bogota");f.dateFormat="yyyy-MM-dd";return f.string(from:manualDate)}
    private func findManualSlots()async{
        let key=manualDateKey,chosen=service
        do{let value=try await pos.request("pet-agenda",["action":"manualSlots","service":chosen,"date":key]);guard key==manualDateKey,chosen==service else{return};manualSlots=value["slots"] as? [String] ?? [];manualHour="";error=manualSlots.isEmpty ? "No hay cupos disponibles":""}catch{self.error=error.localizedDescription}
    }
    private func save(_ action:String)async{
        guard !busy, editorPresentation?.action == action else{return}
        let edit=action
        var payload:JSON=["action":edit]
        switch edit {
        case "saveProduct":payload["name"]=name;payload["price"]=Int(amount) ?? -1;payload["stock"]=Int(stock) ?? -1;payload["active"]=productActive;if !target.isEmpty{payload["productId"]=target.str("id");payload["revision"]=target.num("revision")}
        case "saveOwner":payload["name"]=name;payload["phone"]=phone;payload["notes"]=notes;if !target.isEmpty{payload["ownerUid"]=target.str("uid")}
        case "savePet":payload["ownerUid"]=ownerID;payload["name"]=name;payload["breed"]=breed;payload["size"]=size;payload["species"]=species;payload["sex"]=sex;payload["notes"]=notes;payload["allergies"]=allergies;payload["intervalDays"]=Int(days) ?? -1;if !target.isEmpty{payload["petUid"]=target.str("uid")}
        case "recordService","manualAppointment","walkIn":payload["sex"]=sex;payload["petUid"]=target.str("uid");payload["requestId"]=requestID;payload["service"]=service;payload["price"]=Int(amount) ?? -1;payload["observations"]=notes;if edit=="manualAppointment"{payload["date"]=manualDateKey;payload["hour"]=manualHour}
        case "openCash":payload["opening"]=Int(amount) ?? -1
        case "closeCash":payload["shiftId"]=target.str("id");payload["counted"]=Int(amount) ?? -1
        case "checkout":payload["id"]=target.str("id");payload["cash"]=Int(amount) ?? -1;payload["transfer"]=Int(transfer) ?? -1;payload["transferConfirmed"]=confirmed
        default:return
        }
        busy=true
        do{_ = try await pos.request("pet-agenda",payload);editorPresentation=nil;error="";busy=false;await load()}catch{self.error=error.localizedDescription;busy=false}
    }
}

private struct PetProofCamera:UIViewControllerRepresentable{
    let done:(Data?)->Void
    func makeCoordinator()->Coordinator{Coordinator(done)}
    func makeUIViewController(context:Context)->UIImagePickerController{
        let picker=UIImagePickerController();picker.sourceType = .camera;picker.delegate=context.coordinator;return picker
    }
    func updateUIViewController(_ uiViewController:UIImagePickerController,context:Context){}
    final class Coordinator:NSObject,UIImagePickerControllerDelegate,UINavigationControllerDelegate{
        let done:(Data?)->Void
        init(_ done:@escaping(Data?)->Void){self.done=done}
        func imagePickerControllerDidCancel(_ picker:UIImagePickerController){done(nil)}
        func imagePickerController(_ picker:UIImagePickerController,didFinishPickingMediaWithInfo info:[UIImagePickerController.InfoKey:Any]){done((info[.originalImage] as? UIImage)?.jpegData(compressionQuality:0.85))}
    }
}
