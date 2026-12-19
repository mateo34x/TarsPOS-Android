import SwiftUI

struct PetBotInfoView:View {
    @EnvironmentObject var pos:POS
    @Environment(\.dismiss) private var dismiss
    @State private var address=""
    @State private var maps=""
    @State private var bath=""
    @State private var products=""
    @State private var ranges=""
    @State private var promotions=""
    @State private var policies=""
    @State private var busy=false
    @State private var loaded=false
    @State private var notice=""
    var body:some View{
        NavigationStack{ScrollView{VStack(alignment:.leading,spacing:14){
            NavigationLink{IntelligenceSettingsView()}label:{Panel{HStack{Label("TARS Intelligence",systemImage:"brain.head.profile").font(.headline);Spacer();Image(systemName:"chevron.right")}}}.buttonStyle(.plain)
            Panel{VStack(alignment:.leading,spacing:10){Label("Ubicación",systemImage:"mappin.and.ellipse").font(.headline);TextField("Dirección del negocio",text:$address,axis:.vertical);TextField("Enlace de Google Maps",text:$maps).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()}}
            Panel{VStack(alignment:.leading,spacing:8){Label("¿Qué incluye el baño?",systemImage:"drop").font(.headline);TextEditor(text:$bath).frame(minHeight:100).scrollContentBackground(.hidden)}}
            Panel{VStack(alignment:.leading,spacing:8){Label("Productos que utilizamos",systemImage:"shippingbox").font(.headline);TextEditor(text:$products).frame(minHeight:100).scrollContentBackground(.hidden)}}
            Panel{VStack(alignment:.leading,spacing:8){Label("Rangos de precios por raza",systemImage:"tag").font(.headline);Text("Una línea por raza y servicio. Ejemplo: Cocker | Baño | 35000 | 50000. Usa los nombres exactos de los servicios; son valores aproximados en COP.").font(.caption).foregroundStyle(TarsTheme.muted);TextEditor(text:$ranges).frame(minHeight:170).scrollContentBackground(.hidden)}}
            Panel{VStack(alignment:.leading,spacing:8){Label("Promociones vigentes",systemImage:"tag").font(.headline);TextEditor(text:$promotions).frame(minHeight:100).scrollContentBackground(.hidden);Label("Políticas del negocio",systemImage:"doc.text").font(.headline);TextEditor(text:$policies).frame(minHeight:100).scrollContentBackground(.hidden);Text("Máximo 2000 caracteres por campo. Deja vacío si no aplica.").font(.caption)}}
            if !notice.isEmpty{Text(notice).foregroundStyle(.orange)}
            Button{Task{await save()}}label:{Label("Guardar información",systemImage:"checkmark.circle").frame(maxWidth:.infinity).padding(12)}.buttonStyle(.borderedProminent).disabled(busy || !loaded)
        }.padding(16)}.background(TarsTheme.bg.ignoresSafeArea()).navigationTitle("Información del bot").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cerrar"){dismiss()}}}.task{await load()}}
    }
    private func load()async{busy=true;defer{busy=false};do{let v=try await pos.request("pet-agenda",["action":"botInfo"]);address=v.str("address");maps=v.str("maps");bath=v.str("bath");products=v.str("products");promotions=v.str("promotions");policies=v.str("policies");ranges=v.rows("ranges").map{row in [row.str("breed"),row.str("service"),String(row.num("min")),String(row.num("max"))].joined(separator:" | ")}.joined(separator:"\n");loaded=true;notice=""}catch{notice=error.localizedDescription}}
    private func save()async{
        var rows:[JSON]=[]
        for line in ranges.components(separatedBy:.newlines) where !line.trimmingCharacters(in:.whitespaces).isEmpty{
            let p=line.components(separatedBy:"|").map{$0.trimmingCharacters(in:.whitespaces)}
            guard p.count==4,let min=Int(p[2]),let max=Int(p[3]),min>=0,max>=min else{notice="Revisa cada línea de raza | servicio | mínimo | máximo";return}
            rows.append(["breed":p[0],"service":p[1],"min":min,"max":max])
        }
        busy=true;defer{busy=false}
        do{let r=try await pos.request("pet-agenda",["action":"setBotInfo","info":["address":address,"maps":maps,"bath":bath,"products":products,"ranges":rows,"promotions":promotions,"policies":policies]]);notice=r.str("message")}catch{notice=error.localizedDescription}
    }
}
