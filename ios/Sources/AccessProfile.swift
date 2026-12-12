import Foundation

struct AccessProfile: Codable {
    let origin: String
    let apiKey: String
    let clientID: String
    let clientSecret: String
    static func origin(_ value:String) -> String? {
        let clean=value.trimmingCharacters(in:.whitespacesAndNewlines)
        let trimmed=clean.hasSuffix("/") ? String(clean.dropLast()) : clean
        guard trimmed.count<=261,let u=URLComponents(string:trimmed),u.scheme=="https",
              let h=u.host,h==h.lowercased(),h.count<=253,u.user==nil,u.password==nil,
              u.port==nil,u.path.isEmpty,u.query==nil,u.fragment==nil,trimmed=="https://"+h,
              h.range(of:"^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\\.)+[a-z]{2,63}$",options:.regularExpression) != nil
        else{return nil}
        let blocked=["workers.dev","trycloudflare.com","pages.dev","cloudflareaccess.com","cfargotunnel.com","localhost","local","internal"]
        guard !blocked.contains(where:{h==$0 || h.hasSuffix("."+$0)}) else{return nil}
        return trimmed
    }
    static func validHeader(_ value:String) -> Bool {
        !value.isEmpty && value.utf8.count<=512 && value.utf8.allSatisfy{(33...126).contains($0)}
    }
    var valid:Bool {
        Self.origin(origin)==origin && apiKey.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil &&
        Self.validHeader(clientID) && Self.validHeader(clientSecret)
    }
}
