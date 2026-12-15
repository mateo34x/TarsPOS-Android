import Foundation

// Keep the exact original request; never automatically replay on launch.
struct PendingSale: Codable {
    let host: String
    let mode: String
    let identity: String
    let payload: Data

    var request: JSON? {
        (try? JSONSerialization.jsonObject(with: payload)) as? JSON
    }
    var requestID: String { request?.str("requestId") ?? "" }

    private static func location() throws -> URL {
        let fm=FileManager.default
        let dir=try fm.url(for:.applicationSupportDirectory,in:.userDomainMask,appropriateFor:nil,create:true).appendingPathComponent("TARSRecovery",isDirectory:true)
        try fm.createDirectory(at:dir,withIntermediateDirectories:true,attributes:[.protectionKey:FileProtectionType.complete])
        var excluded=dir
        var values=URLResourceValues()
        values.isExcludedFromBackup=true
        try excluded.setResourceValues(values)
        return dir.appendingPathComponent("pending-sale.json")
    }
    static func load() throws -> PendingSale? {
        let url=try location()
        do {
            let data=try Data(contentsOf:url)
            let record=try JSONDecoder().decode(PendingSale.self,from:data)
            guard let request=record.request,["create","productSale","checkout"].contains(request.str("action")),UUID(uuidString:record.requestID) != nil,
                  ["test","real"].contains(record.mode),!record.host.isEmpty,record.identity.count==64
            else{throw APIError(message:"Registro de recuperación inválido")}
            return record
        } catch let e as CocoaError where e.code == .fileReadNoSuchFile { return nil }
    }
    func save() throws {
        let url=try Self.location()
        let data=try JSONEncoder().encode(self)
        try data.write(to:url,options:[.atomic,.completeFileProtection])
    }
    static func clear() throws {try FileManager.default.removeItem(at:location())}
}
