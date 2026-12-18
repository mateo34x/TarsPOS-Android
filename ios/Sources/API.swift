import Foundation
import Security
import CryptoKit
import SwiftUI
import Network

typealias JSON = [String: Any]
extension Dictionary where Key == String, Value == Any {
    func str(_ key: String, _ fallback: String = "") -> String { self[key] as? String ?? fallback }
    func num(_ key: String) -> Int { self[key] as? Int ?? 0 }
    func flag(_ key: String) -> Bool { self[key] as? Bool ?? false }
    func rows(_ key: String) -> [JSON] { self[key] as? [JSON] ?? [] }
    func obj(_ key: String) -> JSON { self[key] as? JSON ?? [:] }
}
func money(_ n: Int) -> String {
    let f = NumberFormatter(); f.locale = Locale(identifier: "es_CO"); f.numberStyle = .decimal
    return "$" + (f.string(from: NSNumber(value:n)) ?? String(n))
}
struct APIError: LocalizedError { let message: String; var status: Int? = nil; var errorDescription: String? { message } }
final class NoRedirect: NSObject, URLSessionWebSocketDelegate {
    private let pinned:AccessProfile?
    private let edge:Bool
    init(pinned:AccessProfile?=nil,edge:Bool=false){self.pinned=pinned;self.edge=edge;super.init()}
    func urlSession(_ session:URLSession,webSocketTask:URLSessionWebSocketTask,didOpenWithProtocol protocolName:String?){
        if edge{TarsDiagnostics.record(.edgeOpen,code:101)}
    }
    func urlSession(_ session:URLSession,webSocketTask:URLSessionWebSocketTask,didCloseWith closeCode:URLSessionWebSocketTask.CloseCode,reason:Data?){
        if edge{TarsDiagnostics.record(.edgeClose,code:closeCode.rawValue)}
    }
    func urlSession(_ session:URLSession,task:URLSessionTask,didCompleteWithError error:Error?){
        if let error=error{TarsDiagnostics.record(edge ? .edgeError:.requestError,code:(error as NSError).code)}
        if let http=task.response as? HTTPURLResponse{TarsDiagnostics.record(.httpStatus,code:http.statusCode)}
    }
    func urlSession(_ session:URLSession,didReceive challenge:URLAuthenticationChallenge,completionHandler:@escaping (URLSession.AuthChallengeDisposition,URLCredential?)->Void){
        guard let profile=pinned else{completionHandler(.performDefaultHandling,nil);return}
        TarsDiagnostics.record(.tlsChallenge)
        let space=challenge.protectionSpace
        guard profile.valid,profile.isPrivate,space.authenticationMethod==NSURLAuthenticationMethodServerTrust,
              let endpoint=URLComponents(string:profile.origin),
              (profile.isMobile ? (space.host=="127.0.0.1" && space.port>0) : (space.host==endpoint.host && space.port==endpoint.port)),
              let trust=space.serverTrust,let leaf=SecTrustGetCertificateAtIndex(trust,0) else{TarsDiagnostics.record(.tlsContextRejected);completionHandler(.cancelAuthenticationChallenge,nil);return}
        let digest=SHA256.hash(data:SecCertificateCopyData(leaf) as Data).map{String(format:"%02x",Int($0))}.joined()
        guard digest==profile.clientSecret else{TarsDiagnostics.record(.tlsPinRejected);completionHandler(.cancelAuthenticationChallenge,nil);return}
        // The loopback is only byte transport; the pinned QA server presents DNS:tars.invalid.
        let expectedHost=profile.isMobile ? "tars.invalid":space.host
        let policy=SecTrustSetPolicies(trust,SecPolicyCreateSSL(true,expectedHost as CFString))
        guard policy==errSecSuccess else{TarsDiagnostics.record(.tlsPolicyRejected,code:Int(policy));completionHandler(.cancelAuthenticationChallenge,nil);return}
        let anchors=SecTrustSetAnchorCertificates(trust,[leaf] as CFArray)
        let only=SecTrustSetAnchorCertificatesOnly(trust,true)
        guard anchors==errSecSuccess,only==errSecSuccess else{TarsDiagnostics.record(.tlsAnchorRejected,code:Int(anchors==errSecSuccess ? only:anchors));completionHandler(.cancelAuthenticationChallenge,nil);return}
        var trustError:CFError?
        guard SecTrustEvaluateWithError(trust,&trustError) else{TarsDiagnostics.record(.tlsEvaluationRejected,code:trustError.map{CFErrorGetCode($0)} ?? 0);completionHandler(.cancelAuthenticationChallenge,nil);return}
        TarsDiagnostics.record(.tlsVerified)
        completionHandler(.useCredential,URLCredential(trust:trust))
    }
    func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) { completionHandler(nil) }
}
enum Vault {
    static func query(_ remote:Bool) -> [String:Any] { [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"com.tars.pos.ios",kSecAttrAccount as String:remote ? "pilot" : "api"] }
    static func load(remote:Bool) -> String {
        var q = query(remote); q[kSecReturnData as String] = true; q[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?; guard SecItemCopyMatching(q as CFDictionary,&result)==errSecSuccess,let data=result as? Data else {return ""}
        return String(data:data,encoding:.utf8) ?? ""
    }
    static func save(_ token: String,remote:Bool) throws {
        let query=query(remote);let data=Data(token.utf8)
        let status=SecItemUpdate(query as CFDictionary,[kSecValueData as String:data] as CFDictionary)
        if status==errSecSuccess {return}
        guard status==errSecItemNotFound else {throw APIError(message:"No se pudo guardar la clave")}
        var q=query;q[kSecValueData as String]=data;q[kSecAttrAccessible as String]=kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        guard SecItemAdd(q as CFDictionary,nil)==errSecSuccess else {throw APIError(message:"No se pudo guardar la clave")}
    }
    static func clear(remote:Bool) {SecItemDelete(query(remote) as CFDictionary)}
    private static var accessQuery:[String:Any]{[kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"com.tars.pos.ios",kSecAttrAccount as String:"commercial-access-v1"]}
    static func loadAccess(_ host:String)->AccessProfile?{
        var q=accessQuery;q[kSecReturnData as String]=true;q[kSecMatchLimit as String]=kSecMatchLimitOne
        var result:CFTypeRef?
        guard SecItemCopyMatching(q as CFDictionary,&result)==errSecSuccess,let bytes=result as? Data,
              let profile=try? JSONDecoder().decode(AccessProfile.self,from:bytes),profile.valid,profile.origin==host else{return nil}
        return profile
    }
    static func saveAccess(_ profile:AccessProfile)throws{
        let data=try JSONEncoder().encode(profile),q=accessQuery
        let status=SecItemUpdate(q as CFDictionary,[kSecValueData as String:data] as CFDictionary)
        if status==errSecSuccess{return}
        guard status==errSecItemNotFound else{throw APIError(message:"No se pudo guardar Access")}
        var new=q;new[kSecValueData as String]=data;new[kSecAttrAccessible as String]=kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        guard SecItemAdd(new as CFDictionary,nil)==errSecSuccess else{throw APIError(message:"No se pudo guardar Access")}
    }
    static func clearAccess(){SecItemDelete(accessQuery as CFDictionary)}
}
@MainActor final class POS: ObservableObject {
    @Published var host = UserDefaults.standard.string(forKey:"host") ?? ""
    @Published var mode = "test"
    @Published var connected = false
    @Published var busy = false
    @Published var dashboard: JSON = [:]
    @Published var orders: [JSON] = []
    @Published var chats: [JSON] = []
    @Published var notice = ""
    @Published private(set) var networkChange = UUID()
    @Published private(set) var networkAvailable = true
    @Published private(set) var alertsEnabled = UserDefaults.standard.bool(forKey:"operationalAlerts")
    private let monitor = NWPathMonitor()
    private let notifications = LocalNotifications()
    private var alertBaseline: OperationalSnapshot?
    private var inboxLoaded = false
    private var inboxStreamID: UUID?
    private var observedMessages: [String: Set<String>] = [:]

    func setAlerts(_ enabled: Bool) async {
        let granted = enabled ? await notifications.optIn() : false
        alertsEnabled = granted
        UserDefaults.standard.set(granted, forKey:"operationalAlerts")
        if enabled && !granted { notice = "Activa los avisos de TARS POS en Ajustes de iOS." }
    }

    private func markDisconnected(_ reason: String) {
        if connected && mode == "real" && alertsEnabled { notifications.deliver([.disconnected]) }
        connected = false
        inboxStreamID = nil
        cachedOrigin = nil
        connectionStatus = reason
    }

    private func observeInbox(_ conversations: [JSON], online: Bool) {
        guard mode == "real" else { return }
        var orders = Set<String>(), messages = Set<String>(), attention = Set<String>(), transfers = Set<String>()
        var currentMessages: [String: Set<String>] = [:]
        for chat in conversations {
            let id = chat.str("id")
            let draft = chat.obj("draftOrder"), order = chat.obj("activeOrder")
            for row in [draft, order] where !row.str("id").isEmpty { orders.insert(row.str("id")) }
            if chat.str("assigned") == "customer" && !id.isEmpty { attention.insert(id) }
            if draft.str("stage") == "verify_transfer" { transfers.insert(draft.str("id")) }
            if order.obj("locationChange").str("state") == "extra_review" { transfers.insert(order.str("id")) }
            let incoming = Set(chat.rows("messages").filter { $0.str("direction") == "in" }.map { $0.str("id") }.filter { !$0.isEmpty })
            currentMessages[id] = incoming
            if let previous = observedMessages[id], !incoming.subtracting(previous).isEmpty { messages.insert(id) }
        }
        let snapshot = OperationalSnapshot(orders: orders, messages: [], attention: attention, transfers: transfers, online: online)
        if let previous = alertBaseline, alertsEnabled {
            var alerts = snapshot.changes(since: previous)
            if !messages.isEmpty { alerts.append(.message) }
            notifications.deliver(alerts)
        }
        alertBaseline = snapshot
        observedMessages = currentMessages
    }
    @Published private(set) var pendingSale: PendingSale?
    @Published private(set) var recoveryError = ""
    private var saleIdentity:String {
        SHA256.hash(data:Data(token.utf8)).map{String(format:"%02x",Int($0))}.joined()
    }
    var canResumeSale:Bool {
        guard let pending=pendingSale else{return false}
        return connected && !busy && !token.isEmpty && pending.host==host && pending.mode==mode && pending.identity==saleIdentity
    }
    init(){
        if AccessProfile.origin(host)==host || AccessProfile.privateOrigin(host)==host{
            setAccessProfile(Vault.loadAccess(host));token=accessProfile?.apiKey ?? ""
        }else{token=Vault.load(remote:Self.validRegistry(host))}
        monitor.pathUpdateHandler = { [weak self] path in
            Task { @MainActor [weak self] in
                guard let self else { return }
                self.networkAvailable = path.status == .satisfied
                if !self.networkAvailable { self.markDisconnected("Sin conexión de red") }
                self.networkChange = UUID()
            }
        }
        monitor.start(queue: DispatchQueue(label:"com.tars.pos.network"))
        do{pendingSale=try PendingSale.load()}
        catch{recoveryError="No se pudo leer la recuperación local. No registres otra venta hasta revisar el historial."}
    }
    func prepareSale(_ payload:JSON) throws {
        guard pendingSale==nil,recoveryError.isEmpty,connected,!busy,!token.isEmpty else{throw APIError(message:"Hay una venta pendiente o no hay conexión")}
        let record=PendingSale(host:host,mode:mode,identity:saleIdentity,payload:try JSONSerialization.data(withJSONObject:payload))
        try record.save()
        pendingSale=record
    }
    func resumeSale() async -> Bool {
        guard canResumeSale,let record=pendingSale,let payload=record.request else{return false}
        guard await send("action",payload) else{return false}
        do{try PendingSale.clear();pendingSale=nil;return true}
        catch{notice="Venta confirmada por el servidor, pero no se pudo limpiar la recuperación local. Revisa el historial.";return false}
    }
    @Published var filter = "active" {
        didSet {
            guard oldValue != filter else { return }
            orders = []
            nextOffset = nil
        }
    }
    @Published var nextOffset: Int? = nil
    private var token = ""
    var localCatalogScope:String { SHA256.hash(data:Data((host+"|"+token).utf8)).map{String(format:"%02x",$0)}.joined() }
    private var accessProfile:AccessProfile?
    private var privateSession:URLSession?
    var privateCommercial:Bool {AccessProfile.privateOrigin(host)==host}
    private func setAccessProfile(_ profile:AccessProfile?){
        privateSession?.invalidateAndCancel();privateSession=nil;accessProfile=profile
        if let profile,profile.isPrivate,profile.valid{
            let c=URLSessionConfiguration.ephemeral;c.timeoutIntervalForRequest=25;c.urlCache=nil;c.httpCookieStorage=nil
            if profile.isMobile { c.httpMaximumConnectionsPerHost=1 }
            privateSession=URLSession(configuration:c,delegate:NoRedirect(pinned:profile),delegateQueue:nil)
        }
    }
    private func apiSession() throws -> URLSession {
        if privateCommercial{guard let privateSession else{throw APIError(message:"Configura el certificado privado")};return privateSession}
        return session
    }
    var secureCommercial:Bool {AccessProfile.origin(host)==host}
    var commercialAvailable:Bool {connected && dashboard.str("deployment")=="commercial"}
    @Published var connectionStatus = "Sin conexión"
    @Published private(set) var lastConnected: Date? = nil
    private var cachedOrigin:String?
    private var cachedUntil=Date.distantPast
    private var refreshing=false
    private var dashboardFailures=0
    var remote:Bool {Self.validRegistry(host)}
    static func validRegistry(_ value:String)->Bool {
        value.range(of:"^https://[a-z0-9-]+\\.[a-z0-9-]+\\.workers\\.dev$",options:.regularExpression) != nil
    }
    static func validOrigin(_ value:String)->Bool {
        value.range(of:"^https://[a-z0-9-]+\\.trycloudflare\\.com$",options:.regularExpression) != nil
    }
    private func signed(_ message:String,_ signature:String,_ key:String)->Bool {
        guard signature.utf8.count==64, signature.utf8.allSatisfy({ (48...57).contains($0) || (97...102).contains($0) }) else{return false}
        var bytes=[UInt8]();var i=signature.startIndex
        while i<signature.endIndex {let j=signature.index(i,offsetBy:2);guard let byte=UInt8(signature[i..<j],radix:16) else{return false};bytes.append(byte);i=j}
        return HMAC<SHA256>.isValidAuthenticationCode(Data(bytes),authenticating:Data(message.utf8),using:SymmetricKey(data:Data(key.utf8)))
    }
    private func fetchPublic(_ url:URL) async throws -> JSON {
        var req=URLRequest(url:url);req.timeoutInterval=10;req.cachePolicy = .reloadIgnoringLocalCacheData
        let (data,response)=try await session.data(for:req)
        guard let http=response as? HTTPURLResponse,http.statusCode==200,data.count<4096,let value=try JSONSerialization.jsonObject(with:data) as? JSON else{throw APIError(message:"AutoConnect no disponible")}
        return value
    }
    private func resolveOrigin() async throws -> String {
        if let origin=cachedOrigin,Date()<cachedUntil{return origin}
        let g=generation,key=token,registry=host
        guard Self.validRegistry(registry),let url=URL(string:registry+"/v1/endpoint") else{throw APIError(message:"Registro inválido")}
        connectionStatus="Buscando servidor…"
        let record=try await fetchPublic(url)
        let origin=record.str("origin"),expires=record.num("expires"),now=Int(Date().timeIntervalSince1970)
        guard Self.validOrigin(origin),expires>now,expires<=now+360,
              signed("endpoint-v1\n"+origin+"\n"+String(expires),record.str("signature"),key)
        else{throw APIError(message:"Registro vencido o identidad no válida")}
        let nonce=(UUID().uuidString+UUID().uuidString).replacingOccurrences(of:"-",with:"").lowercased()
        guard let proofURL=URL(string:origin+"/autoconnect/proof?nonce="+nonce) else{throw APIError(message:"Dirección inválida")}
        let proof=try await fetchPublic(proofURL)
        guard g==generation,signed("proof-v1\n"+nonce,proof.str("proof"),key) else{throw APIError(message:"Servidor no verificado")}
        cachedOrigin=origin;cachedUntil=min(Date(timeIntervalSince1970:Double(expires)),Date().addingTimeInterval(15))
        return origin
    }
    private let session: URLSession = {
        let c=URLSessionConfiguration.ephemeral;c.timeoutIntervalForRequest=25;c.urlCache=nil;c.httpCookieStorage=nil
        return URLSession(configuration:c,delegate:NoRedirect(),delegateQueue:nil)
    }()
    private var generation=UUID()
    @Published private(set) var configurationID=UUID()
    static func validHost(_ host: String) -> Bool {
        let parts=host.split(separator:".",omittingEmptySubsequences:false)
        guard parts.count==4 else{return false}
        let v=parts.compactMap { part -> Int? in
            guard let octet = Int(part), String(octet) == part else { return nil }
            return octet
        }
        return v.count==4 && v.allSatisfy{(0...255).contains($0)} && v[0]==100 && (64...127).contains(v[1])
    }
    func configure(_ host:String,_ key:String) throws {
        let h=host.trimmingCharacters(in:.whitespacesAndNewlines),k=key.trimmingCharacters(in:.whitespacesAndNewlines)
        guard !busy else{throw APIError(message:"Hay una operación en curso")}
        let clean=h.hasSuffix("/") ? String(h.dropLast()) : h
        let remote=Self.validRegistry(clean)
        guard (remote || Self.validHost(clean)),k.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil else {throw APIError(message:"Usa la URL workers.dev o la IP privada y la clave de 64 caracteres")}
        try Vault.save(k,remote:remote);setAccessProfile(nil);self.host=clean;token=k;UserDefaults.standard.set(clean,forKey:"host");mode="test";configurationID=UUID();reset()
    }
    func configureAccess(_ host:String,_ key:String,_ clientID:String,_ secret:String)throws{
        guard !busy,let origin=AccessProfile.origin(host) else{throw APIError(message:"Usa el dominio HTTPS propio protegido con Access")}
        let profile=AccessProfile(origin:origin,apiKey:key.trimmingCharacters(in:.whitespacesAndNewlines),clientID:clientID.trimmingCharacters(in:.whitespacesAndNewlines),clientSecret:secret.trimmingCharacters(in:.whitespacesAndNewlines))
        guard profile.valid else{throw APIError(message:"Revisa la clave individual y las credenciales Access")}
        try Vault.saveAccess(profile);setAccessProfile(profile);self.host=origin;token=profile.apiKey
        UserDefaults.standard.set(origin,forKey:"host");mode="test";configurationID=UUID();reset()
    }
    private func privateProfile(_ host: String,_ key: String,_ fingerprint: String,_ certificate: String) throws -> AccessProfile {
        guard let origin=AccessProfile.privateOrigin(host) else{throw APIError(message:"Usa https://IP-privada:8766")}
        var pin=fingerprint.trimmingCharacters(in:.whitespacesAndNewlines).lowercased().replacingOccurrences(of:":",with:"")
        let pem=certificate.trimmingCharacters(in:.whitespacesAndNewlines)
        if !pem.isEmpty {
            let start="-----BEGIN CERTIFICATE-----", end="-----END CERTIFICATE-----"
            guard pem.utf8.count<=16384,pem.hasPrefix(start),pem.hasSuffix(end),
                  let bytes=Data(base64Encoded:String(pem.dropFirst(start.count).dropLast(end.count).filter{ !$0.isWhitespace })),
                  SecCertificateCreateWithData(nil,bytes as CFData) != nil else{throw APIError(message:"Certificado PEM inválido")}
            let actual=SHA256.hash(data:bytes).map{String(format:"%02x",Int($0))}.joined()
            guard pin.isEmpty || pin==actual else{throw APIError(message:"La huella y el certificado no coinciden")}
            pin=actual
        }
        let savedKey=accessProfile?.isPrivate==true && !pin.isEmpty && pin==accessProfile?.clientSecret ? accessProfile?.apiKey ?? "" : ""
        let input=key.trimmingCharacters(in:.whitespacesAndNewlines)
        let profile=AccessProfile(origin:origin,apiKey:input.isEmpty ? savedKey:input,clientID:"private-tls-v1",clientSecret:pin)
        guard profile.valid else{throw APIError(message:"Revisa la clave individual y huella SHA-256")}
        return profile
    }
    func configurePrivate(_ host:String,_ key:String,_ fingerprint:String,_ certificate:String = "")throws{
        guard !busy,pendingSale==nil else{throw APIError(message:"Resuelve la operación o venta pendiente antes de cambiar la conexión")}
        let profile=try privateProfile(host,key,fingerprint,certificate)
        try Vault.saveAccess(profile);setAccessProfile(profile);self.host=profile.origin;token=profile.apiKey
        UserDefaults.standard.set(profile.origin,forKey:"host");mode="test";configurationID=UUID();reset()
    }
    func probePrivate(_ host: String,_ key: String,_ pin: String,_ certificate: String = "") async throws -> JSON {
        TarsDiagnostics.record(.appProbe)
        let profile=try privateProfile(host,key,pin,certificate)
        let config=URLSessionConfiguration.ephemeral
        config.urlCache=nil
        let probe=URLSession(configuration:config,delegate:NoRedirect(pinned:profile),delegateQueue:nil)
        defer{probe.finishTasksAndInvalidate()}
        let transport=try await MobileTunnel.origin(profile)
        guard let address=URL(string:transport+"/api/server-control?mode=test") else{throw APIError(message:"URL privada inválida")}
        var request=URLRequest(url:address)
        request.timeoutInterval=10
        request.setValue("Bearer "+profile.apiKey,forHTTPHeaderField:"Authorization")
        request.setValue("close",forHTTPHeaderField:"Connection")
        let data:Data,response:URLResponse
        do{(data,response)=try await probe.data(for:request)}
        catch{let code=(error as NSError).code;TarsDiagnostics.record(.requestError,code:code);throw APIError(message:"Conexión HTTPS no completada (código \(code)). Consulta TARS Diagnóstico.")}
        if let http=response as? HTTPURLResponse{TarsDiagnostics.record(.httpStatus,code:http.statusCode)}
        guard let http=response as? HTTPURLResponse,http.statusCode==200,
              data.count<64*1024,let state=try JSONSerialization.jsonObject(with:data) as? JSON,
              state["running"] is Bool else{throw APIError(message:"Supervisor o clave individual no verificados")}
        return state
    }
    var privateFingerprint: String { privateCommercial ? accessProfile?.clientSecret ?? "" : "" }
    func reset() {generation=UUID();dashboard=[:];orders=[];chats=[];nextOffset=nil;connected=false;cachedOrigin=nil;cachedUntil = .distantPast;connectionStatus="Sin conexión";lastConnected=nil;alertBaseline=nil;observedMessages=[:];inboxLoaded=false;inboxStreamID=nil}
    func switchMode(_ value:String) {guard !busy,value != mode,["test","real"].contains(value) else{return};if value=="real" && (remote || !commercialAvailable){notice="Verifica primero la conexión comercial en Pruebas";return};mode=value;reset()}
    func disconnect(){guard !busy else{return};if secureCommercial || privateCommercial{Vault.clearAccess();setAccessProfile(nil)}else{Vault.clear(remote:remote)};token="";configurationID=UUID();reset()}
    private func makeRequest(_ path:String, _ body:JSON?, _ extra:[URLQueryItem], webSocket:Bool = false) async throws -> URLRequest {
        guard (Self.validHost(host)||remote||secureCommercial||privateCommercial),!token.isEmpty else{throw APIError(message:"Configura primero el servidor en Ajustes")}
        let g=generation, key=token, currentMode=mode
        var url=URLComponents()
        if remote {
            guard currentMode=="test" else{throw APIError(message:"AutoConnect solo permite TEST")}
            let origin=try await resolveOrigin()
            guard g==generation,let parts=URLComponents(string:origin) else{throw CancellationError()}
            url=parts
        } else if secureCommercial || privateCommercial {
            guard let profile=accessProfile,profile.valid,profile.origin==host else{throw APIError(message:"Configura las credenciales del perfil HTTPS")}
            let transport=try await MobileTunnel.origin(profile)
            guard g==generation,!Task.isCancelled,let parts=URLComponents(string:transport) else{throw CancellationError()}
            url=parts
        } else {url.scheme="http";url.host=host;url.port=8766}
        if webSocket { url.scheme = url.scheme == "https" ? "wss" : "ws" }
        url.path="/api/"+path;url.queryItems=[URLQueryItem(name:"mode",value:currentMode)]+extra
        guard let endpoint=url.url else{throw APIError(message:"Dirección inválida")}
        var req=URLRequest(url:endpoint);req.setValue("Bearer "+key,forHTTPHeaderField:"Authorization");req.setValue("application/json",forHTTPHeaderField:"Accept")
        if secureCommercial,let profile=accessProfile,profile.origin==host{req.setValue(profile.clientID,forHTTPHeaderField:"CF-Access-Client-Id");req.setValue(profile.clientSecret,forHTTPHeaderField:"CF-Access-Client-Secret")}
        if let body=body {req.httpMethod="POST";req.setValue("application/json",forHTTPHeaderField:"Content-Type");req.httpBody=try JSONSerialization.data(withJSONObject:body)}
        return req
    }
    func request(_ path:String, _ body:JSON?=nil, _ extra:[URLQueryItem]=[]) async throws -> JSON {
        let g=generation
        let req=try await makeRequest(path,body,extra)
        guard g==generation,!Task.isCancelled else{throw CancellationError()}
        let data:Data,response:URLResponse
        do { (data,response) = try await apiSession().data(for:req) }
        catch {
            if g == generation && !Task.isCancelled && path=="dashboard" { connectionStatus="Reconectando · consulta TARS Diagnóstico" }
            throw error
        }
        guard g==generation,!Task.isCancelled else{throw CancellationError()}
        guard let response=response as? HTTPURLResponse else{throw APIError(message:"Respuesta inválida")}
        if (300..<400).contains(response.statusCode) {
            let reason = (secureCommercial || privateCommercial) ? "Redirección bloqueada · revisa el perfil HTTPS" : "Redirección bloqueada"
            markDisconnected(reason)
            throw APIError(message:reason)
        }
        if response.statusCode == 401 || ((secureCommercial || privateCommercial) && response.statusCode == 403) {
            let reason = secureCommercial ? "Acceso rechazado · revisa Access y la clave individual" : "Clave incorrecta o revocada"
            markDisconnected(reason)
            alertBaseline = nil
            observedMessages = [:]
            dashboard = [:]; orders = []; chats = []; nextOffset = nil; inboxLoaded = false
            throw APIError(message:reason)
        }
        guard data.count<=5*1024*1024,let result=try JSONSerialization.jsonObject(with:data) as? JSON else {throw APIError(message:"Respuesta inválida")}
        guard (200..<300).contains(response.statusCode) else{throw APIError(message:result.str("error","HTTP \(response.statusCode)"),status:response.statusCode)}
        return result
    }
    func streamInbox() async {
        guard networkAvailable,!remote,accessProfile?.isMobile != true,mode=="real" else{return}
        let g=generation
        var delay: UInt64 = 5
        while g==generation && !Task.isCancelled {
            if connected {
                let id=UUID()
                do {
                    let request=try await makeRequest("inbox/ws",nil,[],webSocket:true)
                    guard g==generation,!Task.isCancelled else{return}
                    let socket=try apiSession().webSocketTask(with:request)
                    socket.maximumMessageSize=5*1024*1024
                    socket.resume()
                    defer {
                        socket.cancel(with:.goingAway,reason:nil)
                        if inboxStreamID==id { inboxStreamID=nil }
                    }
                    try await withTaskCancellationHandler {
                        while g==generation && !Task.isCancelled {
                            let frame=try await socket.receive()
                            guard g==generation,connected,!Task.isCancelled else{return}
                            let bytes: Data
                            switch frame {
                            case .data(let value): bytes=value
                            case .string(let value): bytes=Data(value.utf8)
                            @unknown default: throw APIError(message:"Aviso de Inbox inválido")
                            }
                            guard let value=try JSONSerialization.jsonObject(with:bytes) as? JSON,
                                  let conversations=value["conversations"] as? [JSON],
                                  let online=value["online"] as? Bool else {
                                throw APIError(message:"Respuesta de Inbox inválida")
                            }
                            inboxStreamID=id;inboxLoaded=true;delay=5
                            chats=conversations
                            observeInbox(conversations,online:online)
                        }
                    } onCancel: {
                        socket.cancel(with:.goingAway,reason:nil)
                    }
                } catch {
                    // An unavailable or unsupported stream leaves HTTP polling in charge.
                }
            }
            do { try await Task.sleep(nanoseconds:delay * 1_000_000_000) }
            catch { return }
            delay=min(delay * 2,30)
        }
    }

    func poll() async {
        guard networkAvailable else { return }
        var delay: UInt64 = 5
        while !Task.isCancelled {
            await refresh()
            do { try await Task.sleep(nanoseconds:delay * 1_000_000_000) }
            catch { return }
            delay = connected ? 5 : min(delay * 2, 30)
        }
    }

    func refresh() async {
        guard networkAvailable,!Task.isCancelled,!busy,!refreshing,!host.isEmpty,!token.isEmpty else{return}
        refreshing=true;defer{refreshing=false}
        let g=generation
        repeat {
            let f=filter
            do {
                let d=try await request("dashboard",nil,[.init(name:"filter",value:f),.init(name:"view",value:"history"),.init(name:"limit",value:"50")])
                let deployment = remote ? "isolated-demo" : "commercial"
                guard d.str("deployment") == deployment, d["test"] is Bool, d.flag("test") == (mode=="test") else {
                    throw APIError(message:"Identidad del servidor o entorno incorrecto")
                }
                guard g==generation,!busy else{return}
                if f != filter { continue }
                let firstPage = d.rows("orders")
                let ids = firstPage.map { $0.str("id") }
                if orders.count <= firstPage.count || Array(orders.prefix(firstPage.count)).map({ $0.str("id") }) != ids || d["nextOffset"] is NSNull {
                    orders=firstPage
                    nextOffset=d["nextOffset"] as? Int
                } else {
                    orders=firstPage + Array(orders.dropFirst(firstPage.count))
                }
                dashboardFailures=0;lastConnected=Date();dashboard=d;connected=true
                connectionStatus=remote ? "HTTPS · Piloto verificado":secureCommercial ? "HTTPS · Comercial Access":accessProfile?.isMobile==true ? "Datos móviles · TLS":privateCommercial ? "HTTPS · Cloudflare Private":"Servidor privado conectado"
                if !remote && inboxStreamID == nil && (mode == "real" || !inboxLoaded) {
                    guard let i=try? await request("inbox") else{return}
                    guard g==generation,!busy else{return}
                    if inboxStreamID == nil {
                        chats=i.rows("conversations");inboxLoaded=true
                        observeInbox(chats,online:i.flag("online"))
                    }
                }
                if f == filter { return }
            } catch is CancellationError { return }
            catch {
                if g==generation && !Task.isCancelled { dashboardFailures+=1; if !connected || dashboardFailures>=2 { markDisconnected(error.localizedDescription) } else { connectionStatus="Reconectando · sesión conservada" } }
                return
            }
        } while !Task.isCancelled && g==generation && !busy
    }
    func searchServer() async {
        guard !busy,!refreshing else{return}
        cachedOrigin=nil;cachedUntil = .distantPast;await refresh()
    }
    func more() async {
        guard let offset=nextOffset,connected,!busy else{return};let f=filter;busy=true;defer{busy=false}
        do {let d=try await request("dashboard",nil,[.init(name:"filter",value:f),.init(name:"view",value:"history"),.init(name:"limit",value:"50"),.init(name:"offset",value:String(offset))]);guard f==filter else{return};orders += d.rows("orders").filter{n in !orders.contains{$0.str("id")==n.str("id")}};nextOffset=d["nextOffset"] as? Int}
        catch {notice=error.localizedDescription}
    }
    @discardableResult func send(_ path:String,_ body:JSON) async -> Bool {
        guard connected,!busy else{return false};busy=true
        do {let result=try await request(path,body);notice=result.str("message","Guardado");busy=false;await refresh();return true}
        catch {
            if path == "action", body.str("action") == "create", let record=pendingSale, record.request?.str("requestId") == body.str("requestId"), let apiError=error as? APIError, apiError.status == 409, apiError.message == "Método inválido" {
                do {try PendingSale.clear();pendingSale=nil;notice="El servidor rechazó el método de pago. Actualiza el servidor antes de registrar una nueva venta."}
                catch {notice="No se pudo limpiar la recuperación local. Revisa el historial."}
            } else {notice=error.localizedDescription+" · Comprueba el estado antes de repetir."}
            busy=false;return false
        }
    }
}
