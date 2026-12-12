import Foundation
import Security
import CryptoKit
import SwiftUI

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
struct APIError: LocalizedError { let message: String; var errorDescription: String? { message } }
final class NoRedirect: NSObject, URLSessionTaskDelegate {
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
        if AccessProfile.origin(host)==host{
            accessProfile=Vault.loadAccess(host);token=accessProfile?.apiKey ?? ""
        }else{token=Vault.load(remote:Self.validRegistry(host))}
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
    @Published var filter = "active"
    @Published var nextOffset: Int? = nil
    private var token = ""
    private var accessProfile:AccessProfile?
    var secureCommercial:Bool {AccessProfile.origin(host)==host}
    var commercialAvailable:Bool {connected && dashboard.str("deployment")=="commercial"}
    @Published var connectionStatus = "Sin conexión"
    @Published private(set) var lastConnected: Date? = nil
    private var cachedOrigin:String?
    private var cachedUntil=Date.distantPast
    private var refreshing=false
    var remote:Bool {Self.validRegistry(host)}
    static func validRegistry(_ value:String)->Bool {
        value.range(of:"^https://[a-z0-9-]+\\.[a-z0-9-]+\\.workers\\.dev$",options:.regularExpression) != nil
    }
    static func validOrigin(_ value:String)->Bool {
        value.range(of:"^https://[a-z0-9-]+\\.trycloudflare\\.com$",options:.regularExpression) != nil
    }
    private func signed(_ message:String,_ signature:String,_ key:String)->Bool {
        guard signature.count==64 else{return false}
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
        let v=parts.compactMap{Int($0)}
        return v.count==4 && v.allSatisfy{(0...255).contains($0)} && v[0]==100 && (64...127).contains(v[1])
    }
    func configure(_ host:String,_ key:String) throws {
        let h=host.trimmingCharacters(in:.whitespacesAndNewlines),k=key.trimmingCharacters(in:.whitespacesAndNewlines)
        guard !busy else{throw APIError(message:"Hay una operación en curso")}
        let clean=h.hasSuffix("/") ? String(h.dropLast()) : h
        let remote=Self.validRegistry(clean)
        guard (remote || Self.validHost(clean)),k.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil else {throw APIError(message:"Usa la URL workers.dev o la IP privada y la clave de 64 caracteres")}
        try Vault.save(k,remote:remote);accessProfile=nil;self.host=clean;token=k;UserDefaults.standard.set(clean,forKey:"host");mode="test";configurationID=UUID();reset()
    }
    func configureAccess(_ host:String,_ key:String,_ clientID:String,_ secret:String)throws{
        guard !busy,let origin=AccessProfile.origin(host) else{throw APIError(message:"Usa el dominio HTTPS propio protegido con Access")}
        let profile=AccessProfile(origin:origin,apiKey:key.trimmingCharacters(in:.whitespacesAndNewlines),clientID:clientID.trimmingCharacters(in:.whitespacesAndNewlines),clientSecret:secret.trimmingCharacters(in:.whitespacesAndNewlines))
        guard profile.valid else{throw APIError(message:"Revisa la clave individual y las credenciales Access")}
        try Vault.saveAccess(profile);accessProfile=profile;self.host=origin;token=profile.apiKey
        UserDefaults.standard.set(origin,forKey:"host");mode="test";configurationID=UUID();reset()
    }
    func reset() {generation=UUID();dashboard=[:];orders=[];chats=[];nextOffset=nil;connected=false;cachedOrigin=nil;cachedUntil = .distantPast;connectionStatus="Sin conexión";lastConnected=nil}
    func switchMode(_ value:String) {guard !busy,["test","real"].contains(value) else{return};if value=="real" && (remote || !commercialAvailable){notice="Verifica primero la conexión comercial en Pruebas";return};mode=value;reset()}
    func disconnect(){guard !busy else{return};if secureCommercial{Vault.clearAccess();accessProfile=nil}else{Vault.clear(remote:remote)};token="";configurationID=UUID();reset()}
    func request(_ path:String, _ body:JSON?=nil, _ extra:[URLQueryItem]=[]) async throws -> JSON {
        guard (Self.validHost(host)||remote||secureCommercial),!token.isEmpty else{throw APIError(message:"Configura primero el servidor en Ajustes")}
        let g=generation, key=token, currentMode=mode
        var url=URLComponents()
        if remote {
            guard currentMode=="test" else{throw APIError(message:"AutoConnect solo permite TEST")}
            let origin=try await resolveOrigin()
            guard g==generation,let parts=URLComponents(string:origin) else{throw CancellationError()}
            url=parts
        } else if secureCommercial {
            guard let profile=accessProfile,profile.valid,profile.origin==host,let parts=URLComponents(string:profile.origin) else{throw APIError(message:"Configura las credenciales Access")}
            url=parts
        } else {url.scheme="http";url.host=host;url.port=8766}
        url.path="/api/"+path;url.queryItems=[URLQueryItem(name:"mode",value:currentMode)]+extra
        guard let endpoint=url.url else{throw APIError(message:"Dirección inválida")}
        var req=URLRequest(url:endpoint);req.setValue("Bearer "+key,forHTTPHeaderField:"Authorization");req.setValue("application/json",forHTTPHeaderField:"Accept")
        if secureCommercial,let profile=accessProfile,profile.origin==host{req.setValue(profile.clientID,forHTTPHeaderField:"CF-Access-Client-Id");req.setValue(profile.clientSecret,forHTTPHeaderField:"CF-Access-Client-Secret")}
        if let body=body {req.httpMethod="POST";req.setValue("application/json",forHTTPHeaderField:"Content-Type");req.httpBody=try JSONSerialization.data(withJSONObject:body)}
        let data:Data,response:URLResponse
        do {(data,response)=try await session.data(for:req)}catch{if g==generation{cachedOrigin=nil;connected=false};throw error}
        guard g==generation else{throw CancellationError()}
        guard let response=response as? HTTPURLResponse else{throw APIError(message:"Respuesta inválida")}
        if secureCommercial && [302,303,307,308,401,403].contains(response.statusCode){throw APIError(message:"Acceso rechazado · revisa la política Access y la clave individual")}
        guard data.count<=5*1024*1024,let result=try JSONSerialization.jsonObject(with:data) as? JSON else {throw APIError(message:"Respuesta inválida")}
        guard (200..<300).contains(response.statusCode) else{throw APIError(message:result.str("error","HTTP \(response.statusCode)"))}
        return result
    }
    func refresh() async {
        guard !busy,!refreshing,!host.isEmpty,!token.isEmpty else{return}
        refreshing=true;defer{refreshing=false}
        let g=generation, f=filter
        do {
            let d=try await request("dashboard",nil,[.init(name:"filter",value:f),.init(name:"view",value:"history"),.init(name:"limit",value:"50")])
            if secureCommercial && (d.str("deployment") != "commercial" || d.flag("test") != (mode=="test")){throw APIError(message:"Identidad comercial o entorno incorrecto")}
            let i=try await request("inbox")
            guard g==generation,f==filter,!busy else{return}
            lastConnected=Date();dashboard=d;orders=d.rows("orders");nextOffset=d["nextOffset"] as? Int;chats=i.rows("conversations");connected=true;connectionStatus=remote ? "HTTPS · Piloto verificado":secureCommercial ? "HTTPS · Comercial Access":"Servidor privado conectado"
        } catch is CancellationError {} catch {if g==generation{connected=false;cachedOrigin=nil;connectionStatus=error.localizedDescription}}
    }
    func searchServer() async {
        guard !busy,!refreshing else{return}
        cachedOrigin=nil;cachedUntil = .distantPast;await refresh()
    }
    func more() async {
        guard let offset=nextOffset,!busy else{return};busy=true;defer{busy=false}
        do {let d=try await request("dashboard",nil,[.init(name:"filter",value:filter),.init(name:"view",value:"history"),.init(name:"limit",value:"50"),.init(name:"offset",value:String(offset))]);orders += d.rows("orders").filter{n in !orders.contains{$0.str("id")==n.str("id")}};nextOffset=d["nextOffset"] as? Int}
        catch {notice=error.localizedDescription}
    }
    @discardableResult func send(_ path:String,_ body:JSON) async -> Bool {
        guard !busy else{return false};busy=true
        do {let result=try await request(path,body);notice=result.str("message","Guardado");busy=false;await refresh();return true}
        catch {notice=error.localizedDescription+" · Comprueba el estado antes de repetir.";busy=false;return false}
    }
}
