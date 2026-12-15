import SwiftUI

struct PetManagementView: View {
    @EnvironmentObject var pos: POS
    @Environment(\.dismiss) private var dismiss
    let cashier: Bool
    @State private var data: JSON = [:]
    @State private var query = ""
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
    @State private var showEditor = false
    private func cop(_ n:Int)->String { "$ "+n.formatted(.number.locale(Locale(identifier:"es_CO"))) }
    private func date(_ n:Int)->String {
        guard n>0 else{return "Sin visita registrada"}
        let f=DateFormatter();f.locale=Locale(identifier:"es_CO");f.timeZone=TimeZone(identifier:"America/Bogota");f.dateFormat="dd/MM/yyyy"
        return f.string(from:Date(timeIntervalSince1970:Double(n)/1000))
    }
    var body: some View {
        NavigationStack {
            List {
                if !error.isEmpty {Text(error).foregroundStyle(.orange)}
                if busy {ProgressView()}
                if cashier {cashSections} else {clientSections}
            }
            .navigationTitle(cashier ? "Caja":"Clientes")
            .toolbar {ToolbarItem(placement:.cancellationAction){Button("Cerrar"){dismiss()}}
                ToolbarItem(placement:.primaryAction){Button("Actualizar"){Task{await load()}}.disabled(busy)}}
            .task {await load()}
            .refreshable {await load()}
            .sheet(isPresented:$showEditor){editor}
            .sheet(isPresented:$showHistory){historyView}
        }
    }
    @ViewBuilder private var cashSections:some View {
        let current=data.obj("current")
        Section("Turno de caja"){
            if current.isEmpty {Text("Caja cerrada");Button("Abrir caja"){begin("openCash")}}
            else {
                Text("Ventas: "+cop(current.num("total"))).font(.headline)
                Text("Efectivo: "+cop(current.num("cash")))
                Text("Transferencias: "+cop(current.num("transfer")))
                Text("Efectivo esperado: "+cop(current.num("expectedCash")))
                Button("Cerrar caja"){begin("closeCash",current)}
                ForEach(Array(current.rows("sales").enumerated()),id:\.offset){ row in
                    Text(row.element.str("pet")+" · "+row.element.str("service")+" · "+cop(row.element.num("total")))
                }
            }
        }
        Section("Pendientes de cobro (\(data.num("dueCount")))"){
            ForEach(Array(data.rows("due").enumerated()),id:\.offset){row in
                let a=row.element
                Button{begin("checkout",a)}label:{VStack(alignment:.leading){Text(a.str("pet")+" · "+a.str("service"));Text(cop(a.num("price"))).font(.caption)}}
            }
        }
        Section("Últimos cierres"){
            ForEach(Array(data.rows("shifts").enumerated()),id:\.offset){row in
                let sh=row.element
                if sh.num("closed")>0 {Text(date(sh.num("closed"))+" · "+cop(sh.num("total"))+" · Diferencia "+cop(sh.num("difference")))}
            }
        }
    }
    @ViewBuilder private var clientSections:some View {
        Section {
            TextField("Nombre, teléfono o mascota",text:$query)
            Button("Buscar"){Task{await load()}}
            Button("Nuevo cliente"){begin("saveOwner")}
            Text("Clientes encontrados: \(data.num("ownerCount"))").font(.caption)
        }
        ForEach(Array(data.rows("owners").enumerated()),id:\.offset){row in
            let o=row.element
            Section(o.str("name")+" · "+o.str("phone")){
                Button("Editar cliente"){begin("saveOwner",o)}
                Button("Agregar mascota"){ownerID=o.str("uid");begin("savePet")}
                ForEach(Array(o.rows("pets").enumerated()),id:\.offset){item in
                    let p=item.element
                    VStack(alignment:.leading,spacing:6){
                        Text(p.str("name")+" · "+p.str("breed")).font(.headline)
                        Text("Última visita: "+date(p.num("lastVisit"))).font(.caption)
                        Button("Ver historial"){Task{await getHistory(p)}}
                        Button("Editar mascota"){ownerID=o.str("uid");begin("savePet",p)}
                        Button("Registrar servicio realizado"){begin("recordService",p)}
                    }.buttonStyle(.borderless)
                }
            }
        }
    }
    private func begin(_ action:String,_ row:JSON=[:]){
        edit=action;target=row;name=row.str("name");phone=row.str("phone");breed=row.str("breed");size=row.str("size");notes=row.str("notes");allergies=row.str("allergies")
        days=row.num("intervalDays")>0 ? String(row.num("intervalDays")):"30"
        amount=action=="checkout" ? String(row.num("price")):action=="openCash" ? "0":""
        transfer="0";confirmed=false;service=data.rows("services").first?.str("name") ?? "";requestID=UUID().uuidString;showEditor=true
    }
    private var editor:some View{
        NavigationStack{
            Form{
                if edit=="saveOwner"{TextField("Nombre",text:$name);TextField("Teléfono",text:$phone).keyboardType(.phonePad);TextField("Notas",text:$notes)}
                if edit=="savePet"{TextField("Nombre mascota",text:$name);TextField("Raza",text:$breed);TextField("Tamaño",text:$size);TextField("Notas",text:$notes);TextField("Alergias",text:$allergies);TextField("Frecuencia en días",text:$days).keyboardType(.numberPad)}
                if edit=="recordService"{Picker("Servicio",selection:$service){ForEach(data.rows("services").map{$0.str("name")},id:\.self){Text($0).tag($0)}};TextField("Precio COP",text:$amount).keyboardType(.numberPad);TextField("Observaciones",text:$notes)}
                if edit=="openCash" || edit=="closeCash"{TextField(edit=="openCash" ? "Base inicial COP":"Efectivo contado COP",text:$amount).keyboardType(.numberPad)}
                if edit=="checkout"{Text("Total "+cop(target.num("price")));TextField("Efectivo COP",text:$amount).keyboardType(.numberPad);TextField("Transferencia COP",text:$transfer).keyboardType(.numberPad);Toggle("Verifiqué la transferencia si aplica",isOn:$confirmed)}
                if !error.isEmpty{Text(error).foregroundStyle(.orange)}
                Button("Guardar"){Task{await save()}}.disabled(busy)
            }.navigationTitle("Registrar").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cancelar"){showEditor=false}.disabled(busy)}}
        }
    }
    private var historyView:some View {
        NavigationStack {List{
            let p=history.obj("pet")
            Section(p.str("name")){Text("Última visita: "+date(p.num("lastVisit")));Text("Próxima sugerida: "+p.str("nextSuggested"))}
            Section("Servicios"){ForEach(Array(history.rows("history").enumerated()),id:\.offset){row in
                let a=row.element
                VStack(alignment:.leading){Text(a.str("date")+" · "+a.str("service"));Text(cop(a.num("price"))+(a.obj("payment").isEmpty ? " · Sin cobro":" · Pagado")).font(.caption)}
            }}
        }.navigationTitle("Historial").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cerrar"){showHistory=false}}}}
    }
    private func load()async{
        guard !busy else{return};busy=true;defer{busy=false}
        do {data=try await pos.request("pet-agenda",["action":"management","query":query]);error=""} catch {self.error=error.localizedDescription}
    }
    private func getHistory(_ p:JSON)async{
        guard !busy else{return};busy=true;defer{busy=false}
        do {history=try await pos.request("pet-agenda",["action":"petHistory","petUid":p.str("uid")]);showHistory=true;error=""}catch{self.error=error.localizedDescription}
    }
    private func save()async{
        guard !busy else{return}
        var payload:JSON=["action":edit]
        switch edit {
        case "saveOwner":payload["name"]=name;payload["phone"]=phone;payload["notes"]=notes;if !target.isEmpty{payload["ownerUid"]=target.str("uid")}
        case "savePet":payload["ownerUid"]=ownerID;payload["name"]=name;payload["breed"]=breed;payload["size"]=size;payload["notes"]=notes;payload["allergies"]=allergies;payload["intervalDays"]=Int(days) ?? -1;if !target.isEmpty{payload["petUid"]=target.str("uid")}
        case "recordService":payload["petUid"]=target.str("uid");payload["requestId"]=requestID;payload["service"]=service;payload["price"]=Int(amount) ?? -1;payload["observations"]=notes
        case "openCash":payload["opening"]=Int(amount) ?? -1
        case "closeCash":payload["shiftId"]=target.str("id");payload["counted"]=Int(amount) ?? -1
        case "checkout":payload["id"]=target.str("id");payload["cash"]=Int(amount) ?? -1;payload["transfer"]=Int(transfer) ?? -1;payload["transferConfirmed"]=confirmed
        default:return
        }
        busy=true
        do{_ = try await pos.request("pet-agenda",payload);showEditor=false;error="";busy=false;await load()}catch{self.error=error.localizedDescription;busy=false}
    }
}
