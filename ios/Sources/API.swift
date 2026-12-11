import Foundation
import Security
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
    static let query: [String: Any] = [kSecClass as String:kSecClassGenericPassword,kSecAttrService as String:"com.tars.pos.ios",kSecAttrAccount as String:"api"]
    static func load() -> String {
        var q = query; q[kSecReturnData as String] = true; q[kSecMatchLimit as String] = kSecMatchLimitOne
        var result: CFTypeRef?; guard SecItemCopyMatching(q as CFDictionary,&result)==errSecSuccess,let data=result as? Data else {return ""}
        return String(data:data,encoding:.utf8) ?? ""
    }
    static func save(_ token: String) throws {
        let data=Data(token.utf8)
        let status=SecItemUpdate(query as CFDictionary,[kSecValueData as String:data] as CFDictionary)
        if status==errSecSuccess {return}
        guard status==errSecItemNotFound else {throw APIError(message:"No se pudo guardar la clave")}
        var q=query;q[kSecValueData as String]=data;q[kSecAttrAccessible as String]=kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        guard SecItemAdd(q as CFDictionary,nil)==errSecSuccess else {throw APIError(message:"No se pudo guardar la clave")}
    }
    static func clear() {SecItemDelete(query as CFDictionary)}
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
    @Published var filter = "active"
    @Published var nextOffset: Int? = nil
    private var token = Vault.load()
    private let session: URLSession = {
        let c=URLSessionConfiguration.ephemeral;c.timeoutIntervalForRequest=25;c.urlCache=nil;c.httpCookieStorage=nil
        return URLSession(configuration:c,delegate:NoRedirect(),delegateQueue:nil)
    }()
    private var generation=UUID()
    static func validHost(_ host: String) -> Bool {
        let parts=host.split(separator:".",omittingEmptySubsequences:false)
        guard parts.count==4 else{return false}
        let v=parts.compactMap{Int($0)}
        return v.count==4 && v.allSatisfy{(0...255).contains($0)} && v[0]==100 && (64...127).contains(v[1])
    }
    func configure(_ host:String,_ key:String) throws {
        let h=host.trimmingCharacters(in:.whitespacesAndNewlines),k=key.trimmingCharacters(in:.whitespacesAndNewlines)
        guard Self.validHost(h),k.range(of:"^[a-fA-F0-9]{64}$",options:.regularExpression) != nil else {throw APIError(message:"Usa la IP privada de Tailscale y la clave de 64 caracteres")}
        try Vault.save(k);self.host=h;token=k;UserDefaults.standard.set(h,forKey:"host");reset()
    }
    func reset() {generation=UUID();dashboard=[:];orders=[];chats=[];nextOffset=nil;connected=false}
    func switchMode(_ value:String) {guard !busy else{return};mode=value;reset()}
    func disconnect(){guard !busy else{return};Vault.clear();token="";reset()}
    func request(_ path:String, _ body:JSON?=nil, _ extra:[URLQueryItem]=[]) async throws -> JSON {
        guard Self.validHost(host),!token.isEmpty else{throw APIError(message:"Configura primero el servidor en Ajustes")}
        let g=generation
        var url=URLComponents();url.scheme="http";url.host=host;url.port=8766;url.path="/api/"+path;url.queryItems=[URLQueryItem(name:"mode",value:mode)]+extra
        guard let endpoint=url.url else{throw APIError(message:"Dirección inválida")}
        var req=URLRequest(url:endpoint);req.setValue("Bearer "+token,forHTTPHeaderField:"Authorization");req.setValue("application/json",forHTTPHeaderField:"Accept")
        if let body=body {req.httpMethod="POST";req.setValue("application/json",forHTTPHeaderField:"Content-Type");req.httpBody=try JSONSerialization.data(withJSONObject:body)}
        let (data,response)=try await session.data(for:req)
        guard g==generation else{throw CancellationError()}
        guard data.count<=5*1024*1024,let response=response as? HTTPURLResponse,let result=try JSONSerialization.jsonObject(with:data) as? JSON else {throw APIError(message:"Respuesta inválida")}
        guard (200..<300).contains(response.statusCode) else{throw APIError(message:result.str("error","HTTP \(response.statusCode)"))}
        return result
    }
    func refresh() async {
        guard !busy,!host.isEmpty,!token.isEmpty else{return}
        let g=generation, f=filter
        do {
            let d=try await request("dashboard",nil,[.init(name:"filter",value:f),.init(name:"view",value:"history"),.init(name:"limit",value:"50")])
            let i=try await request("inbox")
            guard g==generation,f==filter,!busy else{return}
            dashboard=d;orders=d.rows("orders");nextOffset=d["nextOffset"] as? Int;chats=i.rows("conversations");connected=true
        } catch is CancellationError {} catch {if g==generation{connected=false;notice=error.localizedDescription}}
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
