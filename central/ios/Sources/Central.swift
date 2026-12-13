import SwiftUI
import Security

struct Health: Codable { let server:String; let api:Bool; let whatsapp:String; let tunnel:String; let printer:Bool; let database:Bool; let remoteRestart:Bool; let version:String }
struct Business: Codable,Identifiable { let id:String; let name:String; let online:Bool; let revoked:Bool; let enrolled:Bool; let lastSeen:Double?; let health:Health? }
struct Listing: Codable { let businesses:[Business] }
struct Activation: Codable { let code:String }
struct AuditEvent: Codable { let business:String; let event:String; let at:Double }
struct Events: Codable { let events:[AuditEvent] }
struct Empty: Codable {}
enum CentralError: LocalizedError {
 case invalid, rejected(Int)
 var errorDescription:String? { switch self { case .invalid:return "URL HTTPS o clave inválida.";case .rejected(let code):return "Central respondió HTTP "+String(code) } }
}
enum Vault {
 static let base:[String:Any]=[kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"com.tars.central.admin",kSecAttrAccount as String:"admin"]
 static func read()->String { var q=base;q[kSecReturnData as String]=true;q[kSecMatchLimit as String]=kSecMatchLimitOne;var out:CFTypeRef?;guard SecItemCopyMatching(q as CFDictionary,&out)==errSecSuccess,let d=out as? Data else{return ""};return String(decoding:d,as:UTF8.self) }
 static func save(_ key:String)throws { let d=Data(key.utf8);let s=SecItemUpdate(base as CFDictionary,[kSecValueData as String:d] as CFDictionary);if s==errSecItemNotFound { var q=base;q[kSecValueData as String]=d;q[kSecAttrAccessible as String]=kSecAttrAccessibleWhenUnlockedThisDeviceOnly;guard SecItemAdd(q as CFDictionary,nil)==errSecSuccess else{throw CentralError.invalid} }else if s != errSecSuccess{throw CentralError.invalid} }
 static func clear(){SecItemDelete(base as CFDictionary)}
}
final class NoRedirect:NSObject,URLSessionTaskDelegate {
 func urlSession(_ session:URLSession,task:URLSessionTask,willPerformHTTPRedirection response:HTTPURLResponse,newRequest request:URLRequest,completionHandler:@escaping (URLRequest?)->Void){completionHandler(nil)}
}
@MainActor final class Model:ObservableObject {
 @Published var businesses:[Business]=[]
 @Published var error=""
 @Published var busy=false
 @Published var connected=false
 @Published var origin=UserDefaults.standard.string(forKey:"central.origin") ?? ""
 private var key=Vault.read()
 private let session=URLSession(configuration:.ephemeral,delegate:NoRedirect(),delegateQueue:nil)
 func endpoint(_ base:String,_ route:String)throws->URL { guard let c=URLComponents(string:base),c.scheme=="https",c.host != nil,c.user==nil,c.password==nil,c.query==nil,c.fragment==nil,["","/"].contains(c.path),let u=URL(string:base.trimmingCharacters(in:CharacterSet(charactersIn:"/"))+route) else{throw CentralError.invalid};return u }
 func request<T:Decodable>(_ route:String,body:[String:String]?=nil,using secret:String?=nil,base:String?=nil)async throws->T{
  let k=secret ?? key;guard k.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil else{throw CentralError.invalid}
  var r=URLRequest(url:try endpoint(base ?? origin,route));r.timeoutInterval=12;r.setValue("Bearer "+k,forHTTPHeaderField:"Authorization")
  if let body {r.httpMethod="POST";r.setValue("application/json",forHTTPHeaderField:"Content-Type");r.httpBody=try JSONEncoder().encode(body)}
  let (data,response)=try await session.data(for:r);guard let h=response as? HTTPURLResponse else{throw CentralError.invalid};guard (200...299).contains(h.statusCode) else{throw CentralError.rejected(h.statusCode)};return try JSONDecoder().decode(T.self,from:data)
 }
 func connect(_ candidate:String,_ secret:String)async {guard !busy else{return};busy=true;defer{busy=false};do{let result:Listing=try await request("/v1/businesses",using:secret,base:candidate);try Vault.save(secret);key=secret;origin=candidate;UserDefaults.standard.set(candidate,forKey:"central.origin");businesses=result.businesses;connected=true;error=""}catch{self.error=error.localizedDescription}}
 func refresh()async {guard !busy,!key.isEmpty else{return};busy=true;defer{busy=false};do{let r:Listing=try await request("/v1/businesses");businesses=r.businesses;connected=true;error=""}catch{connected=false;self.error=error.localizedDescription}}
 func register(_ name:String)async->String?{do{let r:Activation=try await request("/v1/businesses",body:["name":name]);await refresh();return r.code}catch{self.error=error.localizedDescription;return nil}}
 func activate(_ id:String)async->String?{do{let r:Activation=try await request("/v1/businesses/"+id+"/activation",body:[:]);return r.code}catch{self.error=error.localizedDescription;return nil}}
 func action(_ id:String,_ op:String)async{do{let _:Empty=try await request("/v1/businesses/"+id+"/"+op,body:[:]);await refresh()}catch{self.error=error.localizedDescription}}
 func events(_ id:String)async->[AuditEvent]{do{let r:Events=try await request("/v1/businesses/"+id+"/events");return r.events}catch{self.error=error.localizedDescription;return []}}
 func logout(){Vault.clear();key="";origin="";UserDefaults.standard.removeObject(forKey:"central.origin");businesses=[];connected=false}
}
@main struct CentralApp:App { @StateObject var model=Model();var body:some Scene {WindowGroup{Root().environmentObject(model).preferredColorScheme(.dark)}} }
struct Root:View {
 @EnvironmentObject var m:Model
 @State private var host=""
 @State private var secret=""
 @State private var name=""
 @State private var code=""
 @State private var showCode=false
 @State private var register=false
 var body:some View {
 NavigationStack{
 List{
 Section { HStack{Label(m.connected ? "Central conectada":"Sin conexión",systemImage:m.connected ? "checkmark.circle.fill":"wifi.slash").foregroundStyle(m.connected ? .green:.orange);Spacer();if m.busy{ProgressView()}};if !m.error.isEmpty{Text(m.error).foregroundStyle(.orange)} }
 if !m.connected {Section("Conectar administrador"){TextField("https://central.tudominio.com",text:$host).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled();SecureField("Clave de administrador",text:$secret);Button("Conectar"){Task{await m.connect(host,secret);if m.connected{secret=""}}}.disabled(m.busy)}}
 if m.connected{
 Section("Centro de operaciones"){HStack{metric("Negocios",m.businesses.count);metric("En línea",m.businesses.filter{$0.online}.count);metric("Sin señal",m.businesses.filter{$0.enrolled && !$0.online && !$0.revoked}.count)};Button{register=true}label:{Label("Registrar negocio",systemImage:"plus.circle")}}
 Section("Clientes"){ForEach(m.businesses){b in NavigationLink{Detail(id:b.id)}label:{HStack{Image(systemName:"storefront").foregroundStyle(.purple);VStack(alignment:.leading){Text(b.name).font(.headline);Text(b.revoked ? "Revocado":b.online ? "En línea":b.enrolled ? "Sin señal":"Esperando activación").font(.caption).foregroundStyle(b.online ? .green:.secondary)};Spacer();if b.online && b.health?.api==false{Image(systemName:"exclamationmark.triangle").foregroundStyle(.orange)}}}}}
 Section{Button("Cerrar sesión",role:.destructive){m.logout()}}
 }
 }.navigationTitle("TARS Central").refreshable{await m.refresh()}.task{host=m.origin;await m.refresh();while !Task.isCancelled{try? await Task.sleep(nanoseconds:15_000_000_000);if !Task.isCancelled{await m.refresh()}}}
 .alert("Registrar negocio",isPresented:$register){TextField("Nombre",text:$name);Button("Crear"){Task{if let c=await m.register(name){name="";code=c;showCode=true}}};Button("Cancelar",role:.cancel){}}
 .sheet(isPresented:$showCode){CodeView(code:code)}
 }}
 func metric(_ title:String,_ count:Int)->some View{VStack(alignment:.leading){Text(title).font(.caption);Text(String(count)).font(.title.bold())}.frame(maxWidth:.infinity,alignment:.leading)}
}
struct CodeView:View{let code:String;@Environment(\.dismiss) var dismiss;var body:some View{NavigationStack{List{Section("Activación de un solo uso"){Text(code).font(.system(.body,design:.monospaced)).textSelection(.enabled);ShareLink(item:code);Text("Vence en 24 horas. Entrega únicamente al negocio autorizado.").font(.caption)}}.navigationTitle("Código de activación").toolbar{Button("Cerrar"){dismiss()}}}}}
struct Detail:View {
 @EnvironmentObject var m:Model
 let id:String
 @State private var events:[AuditEvent]=[]
 @State private var op=""
 @State private var confirm=false
 @State private var code=""
 @State private var show=false
 var body:some View{
 List{if let b=m.businesses.first(where:{$0.id==id}){
 Section("Instalación"){LabeledContent("Estado",value:b.revoked ? "Revocado":b.online ? "En línea":"Sin señal");if let seen=b.lastSeen{LabeledContent("Última señal"){Text(Date(timeIntervalSince1970:seen/1000),style:.relative)}}}
 if let h=b.health{Section("Diagnóstico"){LabeledContent("Servidor",value:h.server);LabeledContent("API",value:h.api ? "Activa":"No confirmada");LabeledContent("WhatsApp",value:h.whatsapp);LabeledContent("Cloudflare",value:h.tunnel);LabeledContent("USB",value:h.printer ? "Detectado":"No confirmado");LabeledContent("Base",value:h.database ? "Válida":"No confirmada");LabeledContent("Reinicio autorizado",value:h.remoteRestart ? "Sí":"No");LabeledContent("Agente",value:h.version)}}
 Section("Soporte"){Button("Reiniciar POS"){op="restart";confirm=true}.disabled(!m.connected || !b.online || b.health?.remoteRestart != true);if !b.enrolled && !b.revoked{Button("Generar nuevo código"){Task{if let c=await m.activate(id){code=c;show=true}}}};Button("Revocar agente",role:.destructive){op="revoke";confirm=true}.disabled(!m.connected || b.revoked)}
 Section("Auditoría"){ForEach(Array(events.reversed().enumerated()),id:\.offset){e in VStack(alignment:.leading){Text(e.element.event);Text(Date(timeIntervalSince1970:e.element.at/1000),style:.time).font(.caption)}}}
 }}
 .navigationTitle(m.businesses.first(where:{$0.id==id})?.name ?? "Negocio")
 .task{events=await m.events(id)}
 .refreshable{await m.refresh();events=await m.events(id)}
 .confirmationDialog(op=="restart" ? "Reiniciar servidor POS autorizado":"Revocar acceso del agente",isPresented:$confirm){Button("Confirmar",role:.destructive){Task{await m.action(id,op);events=await m.events(id)}};Button("Cancelar",role:.cancel){}}
 .sheet(isPresented:$show){CodeView(code:code)}
 }
}
