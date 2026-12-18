import Foundation
import Network
import CryptoKit

// One ephemeral loopback connection per request. URLSession owns the inner TLS handshake.
final class MobileTunnel {
    private let queue = DispatchQueue(label: "com.tars.mobile.transport")
    private let listener: NWListener
    private var client: NWConnection?
    private let edge: URLSession
    private let channel: URLSessionWebSocketTask
    private var waiting: CheckedContinuation<String,Error>?
    private var closed=false

    private init(_ profile:AccessProfile) throws {
        guard profile.valid,profile.isMobile,let url=URL(string:profile.origin),
              let relay=URL(string:"wss"+profile.origin.dropFirst(5)) else {throw URLError(.badURL)}
        let id=url.deletingLastPathComponent().lastPathComponent
        let bytes=Array(profile.apiKey.utf8)
        let secret=Data(stride(from:0,to:bytes.count,by:2).compactMap {
            UInt8(String(decoding:bytes[$0..<$0+2],as:UTF8.self),radix:16)
        })
        guard secret.count==32 else {throw URLError(.userAuthenticationRequired)}
        let proof=HMAC<SHA256>.authenticationCode(for:Data(("TARS/mobile/v1/"+id).utf8),using:SymmetricKey(data:secret))
            .map { String(format:"%02x",$0) }.joined()
        var req=URLRequest(url:relay)
        req.timeoutInterval=10
        req.setValue("Bearer "+proof,forHTTPHeaderField:"Authorization")
        let config=URLSessionConfiguration.ephemeral
        config.httpCookieStorage=nil
        config.urlCache=nil
        edge=URLSession(configuration:config,delegate:NoRedirect(edge:true),delegateQueue:nil)
        channel=edge.webSocketTask(with:req)
        channel.maximumMessageSize=131072
        let params=NWParameters.tcp
        params.requiredLocalEndpoint = .hostPort(host:"127.0.0.1",port:.any)
        listener=try NWListener(using:params)
    }
    static func origin(_ profile:AccessProfile) async throws -> String {
        if !profile.isMobile {return profile.origin}
        let tunnel=try MobileTunnel(profile)
        return try await withCheckedThrowingContinuation { continuation in
            tunnel.start(continuation)
        }
    }
    private func start(_ result:CheckedContinuation<String,Error>) {
        waiting=result
        listener.stateUpdateHandler={ [self] state in
            switch state {
            case .ready:
                guard let port=listener.port else {finish();return}
                TarsDiagnostics.record(.loopbackReady)
                waiting?.resume(returning:"https://127.0.0.1:"+String(port.rawValue))
                waiting=nil
            case .failed: TarsDiagnostics.record(.loopbackFailed);finish()
            default: break
            }
        }
        listener.newConnectionHandler={ [self] connection in
            guard !closed,client==nil else {connection.cancel();return}
            client=connection
            listener.cancel()
            connection.stateUpdateHandler={ [weak self] state in
                guard let self else{return}
                switch state {
                case .ready: self.channel.resume();self.readLocal();self.readEdge()
                case .failed,.cancelled: self.finish()
                default: break
                }
            }
            connection.start(queue:queue)
        }
        listener.start(queue:queue)
        queue.asyncAfter(deadline:.now()+10){ [self] in
            if client==nil {TarsDiagnostics.record(.loopbackFailed);finish()}
        }
    }
    private func readLocal(){
        guard !closed else{return}
        client?.receive(minimumIncompleteLength:1,maximumLength:16384){ [self] data,_,done,error in
            guard error==nil,let data,!data.isEmpty else {if error != nil{TarsDiagnostics.record(.localReadError)};finish();return}
            channel.send(.data(data)){ [self] error in
                queue.async { [self] in
                    if error != nil || done {if error != nil{TarsDiagnostics.record(.edgeSendError)};finish()} else {readLocal()}
                }
            }
        }
    }
    private func readEdge(){
        guard !closed else{return}
        channel.receive { [self] result in
            queue.async { [self] in
                guard !closed else{return}
                guard case .success(.data(let data))=result else {TarsDiagnostics.record(.edgeReadError);finish();return}
                client?.send(content:data,completion:.contentProcessed { [self] error in
                    if error != nil {TarsDiagnostics.record(.localWriteError);finish()} else {readEdge()}
                })
            }
        }
    }
    private func finish(){
        guard !closed else{return}
        closed=true
        TarsDiagnostics.record(.tunnelClosed)
        waiting?.resume(throwing:URLError(.cannotConnectToHost));waiting=nil
        listener.stateUpdateHandler=nil;listener.newConnectionHandler=nil
        listener.cancel();client?.cancel();client=nil
        channel.cancel(with:.goingAway,reason:nil);edge.invalidateAndCancel()
    }
}
