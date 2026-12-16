import UIKit
import SwiftUI
import Security

struct AIDiagnostics:Codable{let counts:[String:Int];let averageMs:Int?;let p95UpperMs:Int?}
struct AIUsage:Codable{let date:String;let attempts:Int;let measured:Int;let input:Int;let output:Int;let total:Int;let unmeasured:Int;let failed:Int;let succeeded:Int?;let unassigned:Int;let diagnostics:AIDiagnostics?}
private func diagnosticLabel(_ key:String)->String{
 let labels=["provider_http":"Errores HTTP","provider_timeout":"Tiempo agotado","provider_error":"Fallos del proveedor","invalid_plan":"Respuestas inválidas","tool_rejected":"Herramientas rechazadas","tool_error":"Fallos de herramientas","context_missing":"Contexto insuficiente","manual":"Mensajes en modo manual","disabled":"IA desactivada","limited":"Consultas limitadas","unanswered":"Sin respuesta automática"]
 return labels[key] ?? key
}
struct AIHealth:Codable{let configured:Bool;let enabled:Bool;let verified:Bool;let model:String;let used:Int;let limit:Int;let metrics:AIUsage}
struct Health: Codable { let intelligence:AIHealth?; let server:String; let api:Bool; let whatsapp:String; let tunnel:String; let printer:Bool; let database:Bool; let remoteRestart:Bool; let version:String }
struct RemoteDiagnostic: Codable { let stage:String; let kind:String; let status:Int?; let codes:[Int]; let message:String; let at:Double }
struct CleanupStatus: Codable { let done:[String]; let state:String; let message:String? }
struct RemoteSetup: Codable {
 let state:String; let ip:String; let email:String; let networkName:String; let stage:String?
 let diagnostic:RemoteDiagnostic?; let recoverable:Bool?; let cleanup:CleanupStatus?
 var stageLabel:String {
  switch stage {case "tunnel":return "Túnel";case "network":return "Red virtual";case "deny","allow":return "Políticas de acceso";case "route":return "Ruta privada";default:return "Sin confirmar"}
 }
}
struct RemoteResponse: Codable { let remote:RemoteSetup? }
struct Business: Codable,Identifiable { let id:String; let name:String; let online:Bool; let revoked:Bool; let enrolled:Bool; let lastSeen:Double?; let healthAt:Double?; let resumedAt:Double?; let health:Health?; let paused:Bool?; let intervalSeconds:Int?; let remote:RemoteSetup?; let product:String?; let productName:String?; let productPort:Int?; let remoteAllowed:Bool?
 var isPet:Bool{product=="pet"}
 var productLabel:String{productName ?? ((product ?? "pos")=="pos" ? "TARS POS" : isPet ? "TARS Pet" : "TARS "+(product ?? "").uppercased())}
 var isPOS:Bool{(product ?? "pos")=="pos"}
 var portLabel:String{if let productPort{return String(productPort)};return isPOS ? "8766":isPet ? "8866":"No registrado"}
 var isPaused:Bool { paused == true }
 var interval:Int { intervalSeconds ?? 60 }
 var status:String { revoked ? "Revocado" : isPaused ? "En pausa" : !enrolled ? "Pendiente de activar" : online ? (health?.server == "stopped" ? "Servidor apagado" : health?.api == true ? "Operativo" : "Agente en línea · API no disponible") : ((resumedAt ?? 0) > (lastSeen ?? 0) && Date().timeIntervalSince1970*1000-(resumedAt ?? 0)<120000 ? "Restableciendo vigilancia":"Sin señal") }
 var statusColor:Color { revoked ? .red : isPaused ? .orange : online ? (health?.api == true && health?.server != "stopped" ? .green : .orange) : .secondary }
}
struct ProductDefinition: Codable,Identifiable { let id:String; let name:String; let port:Int }
struct ProductListing: Codable { let products:[ProductDefinition] }
struct Listing: Codable { let businesses:[Business]; let products:[String]?; let petRemoteReady:Bool? }
struct Activation: Codable { let code:String }
struct AuditEvent: Codable { let business:String; let event:String; let at:Double }
struct Events: Codable { let events:[AuditEvent] }
struct Empty: Codable {}
struct PublicHealth: Codable { let service:String; let version:String; let configured:Bool }
struct MonitorResponse: Codable { let business:Business }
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
 @Published var availableProducts:[String]=["pos"]
 @Published private(set) var supportsPet=false
 @Published private(set) var petRemoteReady=false
 private var locallyRevoked:Set<String> = []
 private func visible(_ rows:[Business])->[Business]{rows.filter{!locallyRevoked.contains($0.id) || $0.revoked}}
 @Published var error=""
 @Published var busy=false
 @Published var connected=false
 @Published var refreshWarning=""
 @Published private(set) var lastVerified:Date?
 @Published private(set) var probeResult=""
 @Published private(set) var probing=false
 var snapshotFresh:Bool{connected && refreshWarning.isEmpty && lastVerified != nil}
 func status(_ b:Business)->String{!snapshotFresh && !b.revoked ? "Estado sin verificar" : b.status}
 func statusColor(_ b:Business)->Color{!snapshotFresh && !b.revoked ? .orange : b.statusColor}
 private var sessionGeneration=0
 private var monitorRevision=0
 @Published var editing: Set<String> = []
 @Published var origin=UserDefaults.standard.string(forKey:"central.origin") ?? ""
 private var key=Vault.read()
 private let session:URLSession = {
  let c=URLSessionConfiguration.ephemeral
  c.urlCache=nil;c.requestCachePolicy = .reloadIgnoringLocalCacheData
  return URLSession(configuration:c,delegate:NoRedirect(),delegateQueue:nil)
 }()
 private func networkReason(_ error:Error)->String{
  if let e=error as? CentralError,case .rejected(let code)=e{return "HTTP "+String(code)}
  if let e=error as? URLError{
   switch e.code{
    case .cannotFindHost,.dnsLookupFailed:return "DNS: no se pudo resolver el servidor"
    case .timedOut:return "Tiempo de espera agotado"
    case .notConnectedToInternet,.networkConnectionLost:return "Conexión de red interrumpida"
    case .cannotConnectToHost:return "No se pudo abrir conexión al servidor"
    case .secureConnectionFailed,.serverCertificateUntrusted,.serverCertificateHasBadDate,.serverCertificateHasUnknownRoot,.serverCertificateNotYetValid:return "Error TLS o certificado"
    default:return "Error de red ("+String(e.errorCode)+")"
   }
  }
  return "Respuesta incompatible o inválida"
 }
 func probeCentral()async{
  guard !probing,!origin.isEmpty else{return}
  let generation=sessionGeneration
  probing=true;defer{probing=false}
  do{
   var r=URLRequest(url:try endpoint(origin,"/health"));r.timeoutInterval=10;r.cachePolicy = .reloadIgnoringLocalCacheData
   let (data,response)=try await session.data(for:r)
   guard let http=response as? HTTPURLResponse else{throw CentralError.invalid}
   guard (200...299).contains(http.statusCode) else{throw CentralError.rejected(http.statusCode)}
   let health=try JSONDecoder().decode(PublicHealth.self,from:data)
   guard health.service=="TARS Central" else{throw CentralError.invalid}
   guard generation==sessionGeneration,!Task.isCancelled else{return}
   probeResult=health.configured ? "Worker accesible · "+health.version : "Worker accesible, sin configurar"
  }catch{
   guard generation==sessionGeneration,!Task.isCancelled else{return}
   probeResult=networkReason(error)
  }
 }
 func endpoint(_ base:String,_ route:String)throws->URL { guard let c=URLComponents(string:base),c.scheme=="https",c.host != nil,c.user==nil,c.password==nil,c.query==nil,c.fragment==nil,["","/"].contains(c.path),let u=URL(string:base.trimmingCharacters(in:CharacterSet(charactersIn:"/"))+route) else{throw CentralError.invalid};return u }
 func request<T:Decodable>(_ route:String,body:[String:String]?=nil,jsonBody:Data?=nil,using secret:String?=nil,base:String?=nil)async throws->T{
  let k=secret ?? key;guard k.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil else{throw CentralError.invalid}
  var r=URLRequest(url:try endpoint(base ?? origin,route));r.timeoutInterval=(route.hasSuffix("/provision") || route.hasSuffix("/recover-remote") || route.hasSuffix("/cleanup-remote")) ? 120:12;r.setValue("Bearer "+k,forHTTPHeaderField:"Authorization")
  if let jsonBody {r.httpMethod="POST";r.setValue("application/json",forHTTPHeaderField:"Content-Type");r.httpBody=jsonBody} else if let body {r.httpMethod="POST";r.setValue("application/json",forHTTPHeaderField:"Content-Type");r.httpBody=try JSONEncoder().encode(body)}
  let (data,response)=try await session.data(for:r);guard let h=response as? HTTPURLResponse else{throw CentralError.invalid};guard (200...299).contains(h.statusCode) else{throw CentralError.rejected(h.statusCode)};return try JSONDecoder().decode(T.self,from:data)
 }
 func connect(_ candidate:String,_ secret:String)async {guard !busy else{return};busy=true;defer{busy=false};do{let result:Listing=try await request("/v1/businesses",using:secret,base:candidate);try Vault.save(secret);key=secret;origin=candidate;UserDefaults.standard.set(candidate,forKey:"central.origin");sessionGeneration+=1;locallyRevoked=[];businesses=visible(result.businesses);availableProducts=result.products ?? ["pos"];supportsPet=result.products?.contains("pet")==true;petRemoteReady=result.petRemoteReady==true;connected=true;lastVerified=Date();probeResult="";refreshWarning="";error=""}catch{self.error=error.localizedDescription}}
 func refresh()async {
  guard !busy,!key.isEmpty,!Task.isCancelled else{return}
  let generation=sessionGeneration,revision=monitorRevision
  busy=true;defer{busy=false}
  do{
   let r:Listing=try await request("/v1/businesses")
   guard generation==sessionGeneration,revision==monitorRevision,!Task.isCancelled else{return}
   businesses=visible(r.businesses);availableProducts=r.products ?? ["pos"];supportsPet=r.products?.contains("pet")==true;petRemoteReady=r.petRemoteReady==true;connected=true;lastVerified=Date();refreshWarning="";error=""
  }catch{
   guard generation==sessionGeneration else{return}
   if Task.isCancelled || error is CancellationError || (error as? URLError)?.code == .cancelled{return}
   if let e=error as? CentralError,case .rejected(let code)=e,[401,403].contains(code){
    connected=false;refreshWarning="";self.error="Autorización rechazada. Verifica la clave de administrador."
   }else{
    // Preserve authenticated session and last known list on transient errors.
    // Never display cached information as freshly verified.
    refreshWarning="Consulta a Central fallida: "+networkReason(error)+". Los estados no están verificados."
    if !connected{self.error="Central no responde. Intenta actualizar."}
   }
  }
 }
 func register(_ name:String,product:String="pos")async->String?{guard availableProducts.contains(product) else{error="Central necesita un backend compatible con TARS Pet.";return nil};do{let r:Activation=try await request("/v1/businesses",body:["name":name,"product":product]);await refresh();return r.code}catch{self.error=error.localizedDescription;return nil}}
 func activate(_ id:String)async->String?{
  guard connected,!editing.contains(id) else{return nil}
  let generation=sessionGeneration
  editing.insert(id);defer{editing.remove(id)}
  do{
   let r:Activation=try await request("/v1/businesses/"+id+"/activation",body:[:])
   guard generation==sessionGeneration,!Task.isCancelled else{return nil}
   guard r.code.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil else{throw CentralError.invalid}
   error="";return r.code
  }catch{
   guard generation==sessionGeneration else{return nil}
   if Task.isCancelled || error is CancellationError || (error as? URLError)?.code == .cancelled{return nil}
   self.error="No se confirmó el código. Comprueba la conexión y genera uno nuevo.";return nil
  }
 }
 @discardableResult func action(_ id:String,_ op:String)async->Bool{
  guard connected,!editing.contains(id) else{return false}
  editing.insert(id);defer{editing.remove(id)}
  do{
   let _:Empty=try await request("/v1/businesses/"+id+"/"+op,body:[:])
   if op=="revoke"{locallyRevoked.insert(id);businesses.removeAll{$0.id==id}}
   await refresh();return true
  }catch{self.error=error.localizedDescription;return false}
 }
 func events(_ id:String)async->[AuditEvent]{do{let r:Events=try await request("/v1/businesses/"+id+"/events");return r.events}catch{self.error=error.localizedDescription;return []}}
 func monitor(_ b:Business,paused:Bool,interval:Int)async{
  guard connected,!editing.contains(b.id) else{return}
  editing.insert(b.id);defer{editing.remove(b.id)}
  do{let r:MonitorResponse=try await request("/v1/businesses/"+b.id+"/monitor",body:["paused":paused ? "true":"false","intervalSeconds":String(interval)])
   monitorRevision+=1
   if let i=businesses.firstIndex(where:{$0.id==b.id}){businesses[i]=r.business}
   await refresh();error=""
  }catch{self.error=error.localizedDescription}
 }
 func provision(_ id:String,ip:String,email:String)async{
  guard connected,!editing.contains(id) else{return}
  editing.insert(id);defer{editing.remove(id)}
  do{
   for _ in 0..<5{
    let r:RemoteResponse=try await request("/v1/businesses/"+id+"/provision",body:["ip":ip,"email":email])
    if r.remote?.state=="ready"{break}
   }
   await refresh();error=""
  }catch{await refresh();self.error=error.localizedDescription}
 }
 func recoverRemote(_ id:String)async{
  guard connected,!editing.contains(id) else{return}
  editing.insert(id);defer{editing.remove(id)}
  do{
   let _:RemoteResponse=try await request("/v1/businesses/"+id+"/recover-remote",body:[:])
   await refresh()
  }catch{await refresh();self.error=error.localizedDescription}
 }
 func disableRemote(_ id:String)async{
  guard connected,!editing.contains(id) else{return}
  editing.insert(id);defer{editing.remove(id)}
  do{let _:RemoteResponse=try await request("/v1/businesses/"+id+"/disable-remote",body:[:]);await refresh()}catch{self.error=error.localizedDescription}
 }
 func cleanupRemote(_ id:String)async{
  guard connected,!editing.contains(id) else{return}
  editing.insert(id);defer{editing.remove(id)}
  do{
   for _ in 0..<4{
    let r:RemoteResponse=try await request("/v1/businesses/"+id+"/cleanup-remote",body:["confirm":id])
    if let index=businesses.firstIndex(where:{$0.id==id}){
     // Refresh after each verified stage, including resumable cleanup.
     _ = index
    }
    await refresh()
    if r.remote?.cleanup?.state=="complete"{break}
   }
  }catch{await refresh();self.error=error.localizedDescription}
 }
 func logout(){sessionGeneration+=1;lastVerified=nil;probeResult="";refreshWarning="";error="";Vault.clear();key="";origin="";UserDefaults.standard.removeObject(forKey:"central.origin");businesses=[];supportsPet=false;petRemoteReady=false;locallyRevoked=[];connected=false}
}

enum Brand {
 static let bg=Color(red:0.055,green:0.06,blue:0.085)
 static let surface=Color(red:0.10,green:0.105,blue:0.145)
 static let accent=Color(red:0.69,green:0.61,blue:1)
 static let border=Color.white.opacity(0.08)
 static let intervals=[60,120,180,300,600,900]
 static func intervalLabel(_ s:Int)->String{"\(s/60) min"}
}
struct Panel<Content:View>:View {
 @ViewBuilder var content:Content
 var body:some View{VStack(alignment:.leading,spacing:14){content}
  .padding(16).frame(maxWidth:.infinity,alignment:.leading)
  .background(Brand.surface,in:RoundedRectangle(cornerRadius:24))
  .overlay{RoundedRectangle(cornerRadius:24).strokeBorder(Brand.border,lineWidth:1)}
 }
}
struct PrimaryButton:ButtonStyle{
 func makeBody(configuration:Configuration)->some View{
  configuration.label.font(.headline).frame(maxWidth:.infinity).padding(14)
   .foregroundStyle(Brand.bg).background(Brand.accent,in:RoundedRectangle(cornerRadius:17))
   .opacity(configuration.isPressed ? 0.7:1)
 }
}
@main struct CentralApp:App {
 @StateObject var model=Model()
 var body:some Scene {WindowGroup{Root().environmentObject(model).preferredColorScheme(.dark).tint(Brand.accent)}}
}
private func utcUsageDay()->String{let f=DateFormatter();f.timeZone=TimeZone(secondsFromGMT:0);f.locale=Locale(identifier:"en_US_POSIX");f.dateFormat="yyyy-MM-dd";return f.string(from:Date())}
struct Root:View {
 @EnvironmentObject var m:Model
 @State private var host=""
 @State private var secret=""
 @State private var search=""
 @State private var register=false
 @State private var manageProducts=false
 @State private var showRevoked=false
 @State private var productFilter="all"
 @Environment(\.scenePhase) private var phase
 var filtered:[Business]{m.businesses.filter{$0.revoked == showRevoked && (productFilter=="all" || ($0.product ?? "pos")==productFilter) && (search.isEmpty||$0.name.localizedCaseInsensitiveContains(search))}}
 var estimate:Int{m.businesses.filter{!$0.revoked && $0.enrolled}.reduce(0){$0+86400/($1.isPaused ? 300:$1.interval)}}
 var body:some View {
  NavigationStack{
   ScrollView{
    VStack(alignment:.leading,spacing:16){
     HStack(spacing:12){
      Image(systemName:"shield.checkered").font(.title2.weight(.semibold)).foregroundStyle(Brand.accent).frame(width:52,height:52).background(Brand.accent.opacity(0.13),in:RoundedRectangle(cornerRadius:18))
      VStack(alignment:.leading,spacing:3){Text("TARS").font(.caption.weight(.bold)).tracking(3).foregroundStyle(Brand.accent);Text("Central").font(.largeTitle.bold())}
      Spacer()
      if m.connected{Button{m.logout()}label:{Image(systemName:"rectangle.portrait.and.arrow.right").padding(10)}.accessibilityLabel("Cerrar sesión")}
     }
     HStack{
      Circle().fill(m.connected && m.refreshWarning.isEmpty ? Color.green:Color.orange).frame(width:8,height:8)
      Text(m.connected ? (m.refreshWarning.isEmpty ? "Central conectada":"Último estado guardado"):"Sin conexión").font(.subheadline.weight(.medium))
      Spacer();if m.busy{ProgressView()}
     }.padding(.horizontal,4)
     if !m.refreshWarning.isEmpty{Panel{Label(m.refreshWarning,systemImage:"clock.arrow.circlepath").foregroundStyle(.orange)}}
     if !m.error.isEmpty{Panel{Label(m.error,systemImage:"exclamationmark.circle").foregroundStyle(.orange)}}
     if !m.origin.isEmpty{Panel{
      Text("Diagnóstico de conexión").font(.headline)
      Text("Worker público · independiente del túnel privado POS/Pet.").font(.caption).foregroundStyle(.secondary)
      if let verified=m.lastVerified{HStack{Text("Última consulta válida");Spacer();Text(verified,style:.relative)}.font(.caption)}
      if !m.probeResult.isEmpty{Text(m.probeResult).font(.caption).textSelection(.enabled)}
      Button{Task{await m.probeCentral();await m.refresh()}}label:{Label(m.probing ? "Comprobando…" : "Comprobar conexión",systemImage:"network")}.disabled(m.probing || m.busy)
     }}
     if !m.connected{
      Panel{
       Text("Conectar administrador").font(.title3.bold())
       TextField("URL HTTPS",text:$host).keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled().padding(13).background(Brand.bg,in:RoundedRectangle(cornerRadius:14))
       SecureField("Clave de administrador",text:$secret).textInputAutocapitalization(.never).autocorrectionDisabled().padding(13).background(Brand.bg,in:RoundedRectangle(cornerRadius:14))
       Button("Conectar"){Task{await m.connect(host.trimmingCharacters(in:.whitespacesAndNewlines),secret.trimmingCharacters(in:.whitespacesAndNewlines));if m.connected{secret=""}}}.buttonStyle(PrimaryButton()).disabled(m.busy)
      }
     }else{
      Panel{
       Text("Centro de operaciones").font(.headline)
       if m.snapshotFresh{HStack(alignment:.top,spacing:10){
        metric("Negocios",m.businesses.filter{!$0.revoked}.count,.white)
        metric("Operativos",m.businesses.filter{$0.online && !$0.isPaused && $0.health?.api == true && $0.health?.server != "stopped"}.count,.green)
        metric("En pausa",m.businesses.filter{$0.isPaused && !$0.revoked}.count,.orange)
       }
       Text("\(m.businesses.filter{$0.enrolled && !$0.online && !$0.isPaused && !$0.revoked}.count) sin señal").font(.caption).foregroundStyle(.secondary)
       }else{Text("No se puede confirmar el estado actual de los negocios.").font(.caption).foregroundStyle(.orange)}
       Button{register=true}label:{Label("Registrar negocio",systemImage:"plus")}.buttonStyle(PrimaryButton())
       Button{manageProducts=true}label:{Label("Administrar productos",systemImage:"square.grid.2x2")}.disabled(!m.snapshotFresh)
      }
      Panel{
       HStack{Text("Uso estimado diario").font(.subheadline.weight(.semibold));Spacer();Text("\(estimate.formatted()) / 100.000").font(.caption.monospacedDigit())}
       ProgressView(value:min(1,Double(estimate)/100000)).tint(Brand.accent)
       Text("Solo agentes; las pausas consultan control cada 5 min. No incluye otras solicitudes.").font(.caption).foregroundStyle(.secondary)
      }
      Panel{
       Label("TARS Intelligence",systemImage:"brain.head.profile").font(.headline)
       let current=m.businesses.filter{!$0.revoked && !$0.isPaused && $0.online && $0.health?.intelligence?.metrics.date==utcUsageDay()}
       let tokenTotal=current.reduce(0){$0+($1.health?.intelligence?.metrics.total ?? 0)}
       let calls=current.reduce(0){$0+($1.health?.intelligence?.metrics.attempts ?? 0)}
       HStack(alignment:.top,spacing:10){metric("Tokens medidos",tokenTotal,Brand.accent);metric("Consultas IA",calls,.white);metric("Reportando",current.count,.green)}
       Text("Hoy UTC · solo negocios en línea con datos del día. Los intentos sin métricas no cuentan como tokens medidos.").font(.caption).foregroundStyle(.secondary)
       if !m.snapshotFresh{Text("Últimos datos guardados").font(.caption).foregroundStyle(.orange)}
      }
      HStack{Text("Negocios").font(.title2.bold());Spacer();Button{Task{await m.refresh()}}label:{Image(systemName:"arrow.clockwise")}.accessibilityLabel("Actualizar")}
      Picker("Producto",selection:$productFilter){Text("Todos").tag("all");ForEach(m.availableProducts,id:\.self){p in Text(p.uppercased()).tag(p)}}.pickerStyle(.segmented)
      Toggle("Mostrar negocios revocados",isOn:$showRevoked).font(.subheadline)
      TextField("Buscar negocio",text:$search).padding(13).background(Brand.surface,in:RoundedRectangle(cornerRadius:16))
      if filtered.isEmpty{Panel{Text("No hay negocios para mostrar").foregroundStyle(.secondary)}}
      ForEach(filtered){b in
       Panel{
        NavigationLink{Detail(id:b.id)}label:{
         HStack(spacing:12){
          Image(systemName:b.isPet ? "pawprint.fill":"storefront").font(.title3).foregroundStyle(Brand.accent).frame(width:44,height:44).background(Brand.accent.opacity(0.12),in:RoundedRectangle(cornerRadius:14))
          VStack(alignment:.leading,spacing:4){Text(b.name).font(.headline).foregroundStyle(.white);Text(b.productLabel).font(.caption).foregroundStyle(Brand.accent);Text(m.status(b)).font(.caption.weight(.medium)).foregroundStyle(m.statusColor(b))}
          Spacer();Image(systemName:"chevron.right").font(.caption).foregroundStyle(.secondary)
         }
        }.buttonStyle(.plain)
        if let ai=b.health?.intelligence{
         Divider()
         HStack{Label(ai.enabled ? "IA activa":"IA inactiva",systemImage:"brain.head.profile").foregroundStyle(ai.enabled ? .green:.secondary);Spacer();Text(ai.metrics.date==utcUsageDay() ? ai.metrics.total.formatted()+" tokens":"Datos de otro día").fontWeight(.semibold).monospacedDigit()}.font(.caption)
         Text("\(ai.metrics.attempts) consultas · \(ai.metrics.unmeasured) sin medición"+(!m.snapshotFresh || !b.online || b.isPaused ? " · último reporte":"")).font(.caption).foregroundStyle(.secondary)
        }else if b.enrolled{Text("Intelligence · sin telemetría").font(.caption).foregroundStyle(.secondary)}
        if !b.revoked{
         HStack{
          Label(b.isPaused ? "Vigilancia pausada":Brand.intervalLabel(b.interval),systemImage:"clock").font(.caption).foregroundStyle(.secondary)
          Spacer()
          Button{Task{await m.monitor(b,paused:!b.isPaused,interval:b.interval)}}label:{
           Label(b.isPaused ? "Reanudar":"Pausar",systemImage:b.isPaused ? "play.fill":"pause.fill").font(.caption.weight(.semibold)).padding(.horizontal,12).padding(.vertical,9).background(Brand.accent.opacity(0.13),in:Capsule())
          }.buttonStyle(.plain).foregroundStyle(Brand.accent).disabled(m.editing.contains(b.id))
         }
        }
       }
      }
     }
     Text("TARS CENTRAL · 0.0.19").font(.caption2.weight(.medium)).tracking(2).foregroundStyle(.secondary).frame(maxWidth:.infinity).padding(.vertical,8)
    }.padding(18)
   }.background(Brand.bg.ignoresSafeArea()).navigationBarTitleDisplayMode(.inline)
    .refreshable{await m.refresh()}
    .onChange(of:phase){value in if value == .active{Task{await m.refresh()}}}
    .task{host=m.origin;await m.refresh();while !Task.isCancelled{try? await Task.sleep(nanoseconds:3_000_000_000);if !Task.isCancelled && phase == .active{await m.refresh()}}}
    .sheet(isPresented:$register){RegisterBusinessView().environmentObject(m)}
    .sheet(isPresented:$manageProducts){ManageProductsView().environmentObject(m)}
  }
 }
 func metric(_ title:String,_ count:Int,_ color:Color)->some View{
  VStack(alignment:.leading,spacing:5){Text(String(count)).font(.system(size:28,weight:.bold,design:.rounded)).foregroundStyle(color);Text(title).font(.caption).foregroundStyle(.secondary)}.frame(maxWidth:.infinity,alignment:.leading)
 }
}
struct ManageProductsView:View{
 @EnvironmentObject var m:Model
 @Environment(\.dismiss) private var dismiss
 @State private var products:[ProductDefinition]=[]
 @State private var id=""
 @State private var name=""
 @State private var port=""
 @State private var error=""
 @State private var busy=false
 var body:some View{
  NavigationStack{
   Form{
    Section("Productos autorizados"){ForEach(products){p in VStack(alignment:.leading){Text(p.name);Text(p.id+" · TCP "+String(p.port)).font(.caption).foregroundStyle(.secondary)}}}
    Section("Nuevo producto"){
     TextField("Identificador (ej. gym)",text:$id).textInputAutocapitalization(.never).autocorrectionDisabled()
     TextField("Nombre comercial",text:$name)
     TextField("Puerto TCP",text:$port).keyboardType(.numberPad)
     Button("Registrar producto"){Task{await create()}}.disabled(busy || !m.connected || id.range(of:"^[a-z][a-z0-9]{1,15}$",options:.regularExpression)==nil || name.trimmingCharacters(in:.whitespacesAndNewlines).count<2 || !(1024...65535).contains(Int(port) ?? 0))
     Text("El acceso remoto de productos nuevos permanece bloqueado hasta su validación.").font(.caption)
    }
    if busy{ProgressView()}
    if !error.isEmpty{Text(error).foregroundStyle(.orange)}
   }.navigationTitle("Productos TARS").toolbar{ToolbarItem(placement:.cancellationAction){Button("Cerrar"){dismiss()}}}
   .task{await load()}
  }
 }
 func load()async{
  guard !busy else{return};busy=true;defer{busy=false}
  do{let r:ProductListing=try await m.request("/v1/products");products=r.products;error=""}catch{self.error="Catálogo no disponible. Comprueba que Central esté actualizado."}
 }
 func create()async{
  guard !busy,let p=Int(port) else{return};busy=true;defer{busy=false}
  do{
   let body=try JSONEncoder().encode(ProductDefinition(id:id,name:name.trimmingCharacters(in:.whitespacesAndNewlines),port:p))
   let r:ProductListing=try await m.request("/v1/products",jsonBody:body)
   products=r.products;id="";name="";port="";error="";await m.refresh()
  }catch{self.error="No se confirmó el registro. Comprueba el identificador, puerto y conexión."}
 }
}
struct RegisterBusinessView:View{
 @EnvironmentObject var m:Model
 @Environment(\.dismiss) private var dismiss
 @FocusState private var focused:Bool
 @State private var name=""
 @State private var product="pos"
 @State private var code:String?
 @State private var submitting=false
 @State private var message=""
 private var trimmed:String{name.trimmingCharacters(in:.whitespacesAndNewlines)}
 private var valid:Bool{trimmed.count>=2 && trimmed.count<=80}
 var body:some View{
  NavigationStack{
   ScrollView{
    VStack(alignment:.leading,spacing:20){
     Image(systemName:code == nil ? "storefront":"checkmark.shield.fill").font(.title.weight(.semibold)).foregroundStyle(Brand.accent).frame(width:60,height:60).background(Brand.accent.opacity(0.14),in:RoundedRectangle(cornerRadius:20))
     if let code{
      Text("Negocio registrado").font(.largeTitle.bold())
      Text("Guarda este código de activación de un solo uso. Vence en 24 horas.").foregroundStyle(.secondary)
      Panel{
       Text(code).font(.system(.body,design:.monospaced)).textSelection(.enabled)
       ShareLink(item:code){Label("Compartir código",systemImage:"square.and.arrow.up")}
      }
      Button("Finalizar"){dismiss()}.buttonStyle(PrimaryButton())
     }else{
      Text("Nuevo negocio").font(.largeTitle.bold())
      Text("Registra un establecimiento para administrar su instalación y supervisar sus servicios.").foregroundStyle(.secondary)
      Panel{
       Text("Producto").font(.headline)
       Picker("Producto",selection:$product){ForEach(m.availableProducts,id:\.self){p in Text("TARS "+p.uppercased()).tag(p)}}.pickerStyle(.inline)
       if !m.supportsPet{Text("TARS Pet requiere el nuevo backend de Central. Los negocios POS siguen disponibles.").font(.caption).foregroundStyle(.orange)}
      }
      VStack(alignment:.leading,spacing:8){
       Text("Nombre del negocio").font(.subheadline.weight(.semibold))
       HStack(spacing:12){
        Image(systemName:"storefront").foregroundStyle(Brand.accent)
        TextField("Ej. Arroz Paichin",text:$name)
         .font(.system(size:19,weight:.medium)).foregroundStyle(.white)
         .textInputAutocapitalization(.words).autocorrectionDisabled()
         .focused($focused).submitLabel(.done).onSubmit{if valid && !submitting{create()}}
         .accessibilityLabel("Nombre del negocio")
       }.padding(16).background(Brand.surface,in:RoundedRectangle(cornerRadius:18))
        .overlay{RoundedRectangle(cornerRadius:18).strokeBorder(focused ? Brand.accent:Brand.border,lineWidth:focused ? 1.5:1)}
       Text("\(trimmed.count) / 80").font(.caption).foregroundStyle(trimmed.count>80 ? Color.orange:Color.secondary)
      }
      Panel{Label("Se generará un código de activación individual.",systemImage:"info.circle").font(.subheadline).foregroundStyle(.secondary)}
      if !message.isEmpty{Text(message).font(.subheadline).foregroundStyle(.orange)}
      Button{create()}label:{if submitting{ProgressView().tint(Brand.bg)}else{Text("Crear negocio")}}.buttonStyle(PrimaryButton()).disabled(!valid || submitting).opacity(valid ? 1:0.5)
      Button("Cancelar"){dismiss()}.frame(maxWidth:.infinity).disabled(submitting)
     }
    }.padding(22)
   }.scrollDismissesKeyboard(.interactively)
    .background(Brand.bg.ignoresSafeArea()).navigationTitle("Registrar negocio").navigationBarTitleDisplayMode(.inline)
    .toolbar{ToolbarItem(placement:.cancellationAction){Button{dismiss()}label:{Image(systemName:"xmark")}.accessibilityLabel("Cerrar").disabled(submitting)}}
    .interactiveDismissDisabled(submitting)
  }
 }
 private func create(){
  guard valid,!submitting else{return}
  focused=false;submitting=true;message=""
  let candidate=trimmed
  Task{
   if let activation=await m.register(candidate,product:product){code=activation}
   else{message=m.error.isEmpty ? "No se confirmó el registro. Actualiza la lista antes de repetir.":m.error}
   submitting=false
  }
 }
}
struct PresentedActivation: Identifiable { let id=UUID(); let code:String }
struct CodeView:View{
 let code:String
 @Environment(\.dismiss) var dismiss
 var body:some View{NavigationStack{ScrollView{Panel{Text("Activación de un solo uso").font(.headline);Text(code).font(.system(.body,design:.monospaced)).textSelection(.enabled);ShareLink(item:code);Text("Vence en 24 horas. Entrega únicamente al negocio autorizado.").font(.caption).foregroundStyle(.secondary)}.padding(18)}.background(Brand.bg.ignoresSafeArea()).navigationTitle("Activación").toolbar{Button("Cerrar"){dismiss()}}}}
}
struct Detail:View {
 @EnvironmentObject var m:Model
 @Environment(\.dismiss) private var dismiss
 let id:String
 @State private var events:[AuditEvent]=[]
 @State private var op=""
 @State private var presentedActivation:PresentedActivation?
 @State private var generatingActivation=false
 @State private var confirm=false
 @State private var remoteIP=""
 @State private var remoteEmail=""
 @State private var confirmRemote=false
 @State private var confirmDisable=false
 @State private var confirmCleanup=false
 private var normalizedIP:String{remoteIP.trimmingCharacters(in:.whitespacesAndNewlines).replacingOccurrences(of:",",with:".")}
 private var validPrivateIP:Bool{
  let parts=normalizedIP.split(separator:".",omittingEmptySubsequences:false)
  guard parts.count==4 else{return false}
  let octets=parts.compactMap{Int($0)}
  guard octets.count==4,octets.allSatisfy({(0...255).contains($0)}),zip(parts,octets).allSatisfy({String($0.0)==String($0.1)}),octets[3] != 0,octets[3] != 255 else{return false}
  return octets[0]==10 || (octets[0]==172 && (16...31).contains(octets[1])) || (octets[0]==192 && octets[1]==168)
 }
 var body:some View{
  ScrollView{
   if let b=m.businesses.first(where:{$0.id==id}){
    VStack(alignment:.leading,spacing:16){
     Panel{
      HStack{Text(b.name).font(.title2.bold());Spacer();Text(m.status(b)).font(.caption.weight(.semibold)).foregroundStyle(m.statusColor(b))}
      Label(b.productLabel,systemImage:b.isPet ? "pawprint.fill":"storefront").font(.subheadline).foregroundStyle(Brand.accent)
      if !m.snapshotFresh{Text("Datos anteriores: no confirman el estado actual del negocio.").font(.caption).foregroundStyle(.orange)}
      if let seen=b.lastSeen{HStack{Text("Última señal").foregroundStyle(.secondary);Spacer();Text(Date(timeIntervalSince1970:seen/1000),style:.relative)}.font(.subheadline)}
      if b.isPaused{Text("Último diagnóstico guardado. El POS sigue operativo localmente.").font(.caption).foregroundStyle(.orange)}
     }
     if !b.revoked{monitorPanel(b)}
     Panel{
      Label("Consumo de Intelligence",systemImage:"brain.head.profile").font(.headline)
      if let ai=b.health?.intelligence{
       Text(ai.enabled ? "IA activa":ai.configured ? "IA desactivada":"Sin configurar").font(.caption).foregroundStyle(ai.enabled ? .green:.secondary)
       Text(ai.metrics.total.formatted()).font(.system(size:38,weight:.bold,design:.rounded)).monospacedDigit().foregroundStyle(Brand.accent)
       Text("Tokens medidos · "+ai.metrics.date+" UTC").font(.caption).foregroundStyle(.secondary)
       statusRow("Entrada",ai.metrics.input.formatted());statusRow("Salida",ai.metrics.output.formatted());statusRow("Consultas del negocio",String(ai.metrics.attempts));statusRow("Sin medición",String(ai.metrics.unmeasured));statusRow("Fallidas",String(ai.metrics.failed))
       if let succeeded=ai.metrics.succeeded{statusRow("Exitosas",succeeded.formatted())}
       statusRow("Consultas disponibles",max(0,ai.limit-ai.used).formatted())
       if let d=ai.metrics.diagnostics{
        if let average=d.averageMs{statusRow("Latencia promedio",average.formatted()+" ms")}
        if let p95=d.p95UpperMs{statusRow("p95 (límite del intervalo)","≤ "+p95.formatted()+" ms")}
        ForEach(["provider_http","provider_timeout","provider_error","invalid_plan","tool_rejected","tool_error","context_missing","manual","disabled","limited","unanswered"],id:\.self){ key in
         if let count=d.counts[key]{statusRow(diagnosticLabel(key),count.formatted())}
        }
       }
       ProgressView(value:Double(ai.used),total:Double(max(1,ai.limit))).tint(Brand.accent)
       Text("Presupuesto compartido del Android: \(ai.used)/\(ai.limit) consultas. Las neuronas consumidas se consultan en Cloudflare.").font(.caption).foregroundStyle(.secondary)
       if ai.metrics.unassigned>0{Text("Hay consultas anteriores sin atribución por producto.").font(.caption).foregroundStyle(.orange)}
       if !m.snapshotFresh || !b.online || b.isPaused || ai.metrics.date != utcUsageDay(){Text("Datos anteriores; no se confirma consumo actual.").font(.caption).foregroundStyle(.orange)}
       if let at=b.healthAt{Text("Último reporte: ")+Text(Date(timeIntervalSince1970:at/1000),style:.relative)}
      }else{Text("Sin métricas. Actualiza el servidor y su agente Central.").font(.caption).foregroundStyle(.secondary)}
     }
     if let h=b.health{Panel{
      Text("Diagnóstico").font(.headline)
      if let at=b.healthAt ?? b.lastSeen{HStack{Text("Diagnóstico recibido");Spacer();Text(Date(timeIntervalSince1970:at/1000),style:.relative)}.font(.caption)}
      if !m.snapshotFresh || !b.online || b.isPaused{Text("Último diagnóstico conocido; no representa el estado actual.").font(.caption).foregroundStyle(.orange)}
      statusRow("Servidor",h.server);statusRow("API",h.api ? "Activa":"No confirmada");statusRow("WhatsApp",h.whatsapp);statusRow("Cloudflare",h.tunnel);if b.isPOS{statusRow("Impresora USB",h.printer ? "Detectada":"No confirmada")};statusRow("Base de datos",h.database ? "Válida":"No confirmada");statusRow("Reinicio autorizado",h.remoteRestart ? "Sí":"No");statusRow("Agente",h.version)
     }}
     if !b.revoked{if !(b.remoteAllowed ?? (b.isPOS || (b.isPet && m.petRemoteReady))) && b.remote == nil{Panel{Label("Acceso remoto pendiente",systemImage:"lock.shield");Text("Supervisión disponible; el acceso privado de este producto requiere validación.").font(.caption).foregroundStyle(.secondary);if b.isPet{Text("ID del negocio para piloto privado").font(.caption);Text(b.id).font(.caption.monospaced()).textSelection(.enabled);Button("Copiar ID"){UIPasteboard.general.string=b.id}}}}else{privateAccessPanel(b)}}else if b.remote != nil{cleanupPanel(b)}
     Panel{
      Text("Soporte").font(.headline)
      Button{op="restart";confirm=true}label:{Label("Reiniciar "+b.productLabel,systemImage:"arrow.clockwise")}.disabled(!m.snapshotFresh || !b.online || b.isPaused || b.health?.remoteRestart != true)
      if !b.enrolled && !b.revoked{
       Button{
        guard !generatingActivation else{return}
        generatingActivation=true
        Task{
         defer{generatingActivation=false}
         if let c=await m.activate(id){presentedActivation=PresentedActivation(code:c)}
        }
       }label:{
        if generatingActivation{HStack{ProgressView();Text("Generando código…")}}else{Label("Generar nuevo código",systemImage:"key")}
       }.disabled(generatingActivation || !m.connected || m.editing.contains(id))
      }
      Button("Revocar negocio",role:.destructive){op="revoke";confirm=true}.disabled(!m.connected||b.revoked||m.editing.contains(id))
     }
     Panel{
      Text("Auditoría").font(.headline)
      ForEach(Array(events.reversed().enumerated()),id:\.offset){e in VStack(alignment:.leading,spacing:3){Text(e.element.event).font(.subheadline);Text(Date(timeIntervalSince1970:e.element.at/1000),style:.time).font(.caption).foregroundStyle(.secondary)}}
      if events.isEmpty{Text("Sin eventos").font(.caption).foregroundStyle(.secondary)}
     }
     if !m.error.isEmpty{Text(m.error).font(.caption).foregroundStyle(.orange)}
    }.padding(18)
   }
  }.background(Brand.bg.ignoresSafeArea()).navigationTitle("Negocio").navigationBarTitleDisplayMode(.inline)
   .task{events=await m.events(id);while !Task.isCancelled{try? await Task.sleep(nanoseconds:3_000_000_000);if !Task.isCancelled{await m.refresh()}}}
   .refreshable{await m.refresh();events=await m.events(id)}
   .confirmationDialog(op=="restart" ? "Reiniciar servidor autorizado":"Revocar negocio y retirarlo de la lista",isPresented:$confirm){Button("Confirmar",role:.destructive){Task{let operation=op;if await m.action(id,operation){if operation=="revoke"{dismiss()}else{events=await m.events(id)}}}};Button("Cancelar",role:.cancel){}}
   .confirmationDialog("Preparar red privada para este negocio y correo",isPresented:$confirmRemote){Button("Preparar"){Task{await m.provision(id,ip:normalizedIP,email:remoteEmail.trimmingCharacters(in:.whitespacesAndNewlines).lowercased())}};Button("Cancelar",role:.cancel){}}
   .confirmationDialog("Deshabilitar ruta privada; el POS local seguirá activo",isPresented:$confirmDisable){Button("Deshabilitar",role:.destructive){Task{await m.disableRemote(id)}};Button("Cancelar",role:.cancel){}}
   .confirmationDialog("Retirar infraestructura privada de este negocio revocado",isPresented:$confirmCleanup){Button("Eliminar recursos Cloudflare",role:.destructive){Task{await m.cleanupRemote(id);events=await m.events(id)}};Button("Cancelar",role:.cancel){}} message:{Text("Se retiran únicamente el túnel, las aplicaciones Access y la red registrados. No se borran pedidos ni WhatsApp del Android. Detén antes el conector de este negocio.")}
   .sheet(item:$presentedActivation){activation in CodeView(code:activation.code)}
 }

 private func cleanupPanel(_ b:Business)->some View{
  Panel{
   Text("Retirada de infraestructura").font(.headline)
   if let r=b.remote{
    Text(r.networkName).font(.caption).textSelection(.enabled)
    let done=r.cleanup?.done ?? []
    statusRow("Ruta privada",r.state=="disabled" ? "Deshabilitada":"Revisión requerida")
    statusRow("Túnel",done.contains("tunnel") ? "Retirado":"Pendiente")
    statusRow("Access",done.contains("deny") && done.contains("allow") ? "Retirado":"Pendiente")
    statusRow("Red virtual",done.contains("network") ? "Retirada":"Pendiente")
    if let message=r.cleanup?.message{Text(message).font(.caption).foregroundStyle(.orange)}
    if r.cleanup?.state=="complete"{Label("Infraestructura retirada",systemImage:"checkmark.shield").foregroundStyle(.green)}
    else{
     Text("Detén el conector del Android antes de limpiar. Se conserva el registro de auditoría.").font(.caption).foregroundStyle(.secondary)
     Button(r.cleanup?.state=="blocked" ? "Comprobar y continuar limpieza":"Eliminar recursos Cloudflare",role:.destructive){confirmCleanup=true}.disabled(remoteBusy || r.state != "disabled")
     if m.editing.contains(id){ProgressView("Verificando recursos…")}
    }
   }else{Text("Este negocio no tiene infraestructura privada registrada.").font(.caption).foregroundStyle(.secondary)}
  }
 }
 private var remoteBusy:Bool{m.editing.contains(id) || !m.connected}
 private var remoteFormDisabled:Bool{
  remoteBusy || !validPrivateIP || remoteEmail.trimmingCharacters(in:.whitespacesAndNewlines).isEmpty
 }
 private func remoteStateLabel(_ state:String)->String{
  switch state{
  case "ready":return "Ruta preparada"
  case "disabled":return "Deshabilitado"
  case "uncertain","creating","disabling":return "Requiere revisión"
  default:return "Preparación pendiente"
  }
 }
 private func monitorPanel(_ b:Business)->some View{
      Panel{
       Text("Vigilancia").font(.headline)
       Picker("Intervalo",selection:Binding(get:{b.interval},set:{v in Task{await m.monitor(b,paused:b.isPaused,interval:v)}})){
        ForEach(Brand.intervals,id:\.self){v in Text(Brand.intervalLabel(v)).tag(v)}
       }.pickerStyle(.menu).disabled(!m.connected||m.editing.contains(id))
       Button{Task{await m.monitor(b,paused:!b.isPaused,interval:b.interval)}}label:{Label(b.isPaused ? "Reanudar vigilancia":"Pausar vigilancia",systemImage:b.isPaused ? "play.fill":"pause.fill")}.buttonStyle(PrimaryButton()).disabled(!m.connected||m.editing.contains(id))
       Text("Los cambios llegan según el intervalo del agente. POS admite control ligero adaptativo; PET mantiene su intervalo actual.").font(.caption).foregroundStyle(.secondary)
       if let h=b.health,!(b.isPet ? ["0.0.6-pet","0.0.7-pet","0.0.8-pet"]:["0.0.4","0.0.5","0.0.6","0.0.7","0.0.8"]).contains(h.version){Text("Agente anterior: actualizar para aplicar intervalos y pausa en el Android.").font(.caption).foregroundStyle(.orange)}
      }

 }
 private func privateAccessPanel(_ b:Business)->some View{
  Panel{
   Text("Acceso privado · "+b.portLabel).font(.headline)
   if let r=b.remote{existingRemote(r)}else{remoteForm}
       if m.editing.contains(id){ProgressView()}
       Text("Crea una red virtual independiente, políticas de acceso y ruta /32. El Android recibe su token sin mostrarlo. Requiere Cloudflare One con identidad y red virtual autorizadas; prueba desde otra red.").font(.caption).foregroundStyle(.secondary)

  }
 }
 private func existingRemote(_ r:RemoteSetup)->some View{
  VStack(alignment:.leading,spacing:14){
        statusRow("Estado",remoteStateLabel(r.state))
        statusRow("IP",r.ip);statusRow("Correo autorizado",r.email)
        Text(r.networkName).font(.caption.monospaced()).textSelection(.enabled)
        if r.state != "ready" && r.state != "disabled"{remoteDiagnostics(r)}
        if r.state=="ready"{Button("Deshabilitar ruta",role:.destructive){confirmDisable=true}.disabled(remoteBusy)}
        if r.state=="pending"{Button("Continuar preparación"){Task{await m.provision(id,ip:r.ip,email:r.email)}}.disabled(remoteBusy)}

  }
 }
 private func remoteDiagnostics(_ r:RemoteSetup)->some View{
  VStack(alignment:.leading,spacing:10){
         statusRow("Etapa",r.stageLabel)
         if let d=r.diagnostic{
          Label(d.message,systemImage:"exclamationmark.triangle").font(.subheadline).foregroundStyle(.orange)
          if let status=d.status{statusRow("HTTP Cloudflare",String(status))}
          if !d.codes.isEmpty{statusRow("Códigos API",d.codes.map{String($0)}.joined(separator:", "))}
          Text(Date(timeIntervalSince1970:d.at/1000),style:.time).font(.caption).foregroundStyle(.secondary)
         }
         if r.recoverable == true{
          Button{Task{await m.recoverRemote(id)}}label:{Label("Comprobar y recuperar",systemImage:"arrow.clockwise")}.buttonStyle(PrimaryButton()).disabled(remoteBusy)
          Text("Consulta el túnel exacto sin crear ni eliminar recursos. Si no existe, podrás continuar la preparación.").font(.caption).foregroundStyle(.secondary)
         }else if r.state=="uncertain" || r.state=="creating" || r.state=="disabling"{
          Text("La recuperación automática de esta etapa no está disponible. Revisa los recursos existentes antes de continuar.").font(.caption).foregroundStyle(.orange)
         }

  }
 }
 private var remoteForm:some View{
  VStack(alignment:.leading,spacing:14){
        Text("IP privada Wi-Fi").font(.subheadline.weight(.semibold))
        TextField("192.168.1.2",text:$remoteIP)
         .keyboardType(.URL).textInputAutocapitalization(.never).autocorrectionDisabled()
         .font(.system(.body,design:.monospaced)).padding(14)
         .background(Brand.bg,in:RoundedRectangle(cornerRadius:14))
         .onChange(of:remoteIP){value in
          let normalized=value.replacingOccurrences(of:",",with:".")
          if normalized != value{remoteIP=normalized}
         }
         .accessibilityLabel("IP privada Wi-Fi del Android")
        if !remoteIP.isEmpty && !validPrivateIP{Text("Introduce una IPv4 privada completa, por ejemplo 192.168.1.2.").font(.caption).foregroundStyle(.orange)}
        TextField("Correo del propietario",text:$remoteEmail).keyboardType(.emailAddress).textInputAutocapitalization(.never).autocorrectionDisabled().padding(12).background(Brand.bg,in:RoundedRectangle(cornerRadius:12))
        Button("Preparar acceso privado"){confirmRemote=true}.buttonStyle(PrimaryButton()).disabled(remoteFormDisabled)

  }
 }
 func statusRow(_ title:String,_ value:String)->some View{
  HStack{Text(title).foregroundStyle(.secondary);Spacer();Text(value).multilineTextAlignment(.trailing)}.font(.subheadline)
 }
}
