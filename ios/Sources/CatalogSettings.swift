import SwiftUI
struct CatalogSettings:View{
 @EnvironmentObject var pos:POS
 @State private var editIndex:Int?=nil
 @State private var show=false
 @State private var name=""
 @State private var price=""
 @State private var revision=0
 @State private var remove:Int?=nil
 var products:[JSON]{pos.dashboard.rows("products")}
 var body:some View{
  List{
   Section{Text("Catálogo de productos del negocio PET. Los precios anteriores se conservan. Las citas se valoran por separado.").font(.footnote);Button("Añadir producto"){edit(nil)}} 
   Section("Productos activos"){
    if !products.contains(where:{$0["active"] as? Bool ?? true}){Text("Catálogo vacío")}
    ForEach(Array(products.indices.filter{products[$0]["active"] as? Bool ?? true}),id:\.self){i in
     HStack{VStack(alignment:.leading){Text(products[i].str("name"));Text(money(products[i].num("price"))).font(.caption)};Spacer();Button("Editar"){edit(i)}.buttonStyle(.borderless);Button(role:.destructive){revision=pos.dashboard.num("catalogRevision");remove=i}label:{Image(systemName:"trash")}.buttonStyle(.borderless)}
    }
   }
  }.navigationTitle("Productos").disabled(pos.busy || !pos.connected || pos.pendingSale != nil)
  .sheet(isPresented:$show){NavigationStack{Form{TextField("Nombre",text:$name);TextField("Precio COP",text:$price).keyboardType(.numberPad);Button("Guardar"){let payload:JSON=["action":"catalog","operation":editIndex==nil ? "add":"edit","index":editIndex ?? -1,"revision":revision,"name":name.trimmingCharacters(in:.whitespacesAndNewlines),"price":Int(price) ?? 0];Task{if await pos.send("action",payload){show=false}}}.disabled(pos.busy || name.trimmingCharacters(in:.whitespacesAndNewlines).count<2 || (Int(price) ?? 0)<1 || (Int(price) ?? 0)>10000000)}.navigationTitle(editIndex==nil ? "Nuevo producto":"Editar producto").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cancelar"){show=false}}}}}
  .confirmationDialog("Retirar producto del catálogo",isPresented:Binding(get:{remove != nil},set:{if !$0{remove=nil}}),titleVisibility:.visible){Button("Eliminar",role:.destructive){if let index=remove{let payload:JSON=["action":"catalog","operation":"delete","index":index,"revision":revision];remove=nil;Task{await pos.send("action",payload)}}};Button("Cancelar",role:.cancel){remove=nil}}message:{Text("Se conserva el historial de los pedidos anteriores.")}
 }
 func edit(_ i:Int?){editIndex=i;revision=pos.dashboard.num("catalogRevision");name=i.map{products[$0].str("name")} ?? "";price=i.map{String(products[$0].num("price"))} ?? "";show=true}
}
