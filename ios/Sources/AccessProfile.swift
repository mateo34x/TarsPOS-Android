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
    static func mobileOrigin(_ value:String)->String? {
        let pattern=#"^https://tars-mobile-qa[.][a-z0-9][a-z0-9-]{0,62}[.]workers[.]dev/v1/mobile/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}/client$"#
        guard value.utf8.count<200,let match=value.range(of:pattern,options:.regularExpression),
              match==value.startIndex..<value.endIndex else{return nil}
        return value
    }
    var isMobile:Bool {Self.mobileOrigin(origin) != nil}
    static func privateOrigin(_ value:String) -> String? {
        let clean=value.trimmingCharacters(in:.whitespacesAndNewlines)
        let trimmed=clean.hasSuffix("/") ? String(clean.dropLast()) : clean
        if let mobile=mobileOrigin(trimmed){return mobile}
        guard let u=URLComponents(string:trimmed),u.scheme=="https",let h=u.host,u.port==8766,
              u.user==nil,u.password==nil,u.path.isEmpty,u.query==nil,u.fragment==nil,
              trimmed=="https://"+h+":8766" else{return nil}
        let parts=h.split(separator:".",omittingEmptySubsequences:false)
        let v=parts.compactMap{Int($0)}
        guard parts.count==4,v.count==4,v.allSatisfy({(0...255).contains($0)}),
              v.map({String($0)}).joined(separator:".")==h,
              v[0]==10 || (v[0]==172 && (16...31).contains(v[1])) || (v[0]==192 && v[1]==168) else{return nil}
        return trimmed
    }
    static func hex64(_ value:String)->Bool {value.utf8.count==64 && value.utf8.allSatisfy{(48...57).contains($0)||(97...102).contains($0)}}
    var isPrivate:Bool {Self.privateOrigin(origin)==origin}
    var valid:Bool {
        if isPrivate {return Self.hex64(apiKey) && clientID=="private-tls-v1" && Self.hex64(clientSecret)}
        return
        Self.origin(origin)==origin && apiKey.range(of:"^[a-f0-9]{64}$",options:.regularExpression) != nil &&
        Self.validHeader(clientID) && Self.validHeader(clientSecret)
    }
}
