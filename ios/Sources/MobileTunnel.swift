import Foundation
import Network
import CryptoKit

// One stable loopback origin is shared by every request for one mobile profile.
// URLSession can therefore reuse the inner TLS/HTTP connection instead of
// opening a Cloudflare WebSocket for every screen refresh.
final class MobileTunnel {
    private static let poolQueue = DispatchQueue(label: "com.tars.mobile.transport.pool")
    private static var pool: [String: MobileTunnel] = [:]
    private static var order: [String] = []
    private static let maximumTunnels = 4

    private let queue = DispatchQueue(label: "com.tars.mobile.transport")
    private let listener: NWListener
    private let edgeRequest: URLRequest
    private var originValue: String?
    private var waiters: [CheckedContinuation<String, Error>] = []
    private var pending: [NWConnection] = []
    private var bridges: [Bridge] = []
    private var stopped = false

    private init(_ profile: AccessProfile) throws {
        guard profile.valid, profile.isMobile,
              let endpoint = URL(string: profile.origin),
              let relay = URL(string: profile.origin.replacingOccurrences(of: "https://", with: "wss://"))
        else { throw URLError(.badURL) }

        let id = endpoint.deletingLastPathComponent().lastPathComponent
        let bytes = Array(profile.apiKey.utf8)
        guard bytes.count == 64 else { throw URLError(.userAuthenticationRequired) }
        let secret = Data(stride(from: 0, to: bytes.count, by: 2).compactMap { index in
            UInt8(String(decoding: bytes[index..<index + 2], as: UTF8.self), radix: 16)
        })
        guard secret.count == 32 else { throw URLError(.userAuthenticationRequired) }

        let proof = HMAC<SHA256>.authenticationCode(
            for: Data(("TARS/mobile/v1/" + id).utf8),
            using: SymmetricKey(data: secret)
        ).map { String(format: "%02x", $0) }.joined()

        var request = URLRequest(url: relay)
        request.timeoutInterval = 10
        request.setValue("Bearer " + proof, forHTTPHeaderField: "Authorization")
        edgeRequest = request

        let parameters = NWParameters.tcp
        parameters.requiredLocalEndpoint = .hostPort(host: "127.0.0.1", port: .any)
        listener = try NWListener(using: parameters)
        listener.stateUpdateHandler = { [weak self] state in self?.listenerState(state) }
        listener.newConnectionHandler = { [weak self] connection in self?.enqueue(connection) }
        listener.start(queue: queue)
        queue.asyncAfter(deadline: .now()+8) { [weak self] in
            guard let self, self.originValue == nil else { return }; self.failListener()
        }
    }

    static func origin(_ profile: AccessProfile) async throws -> String {
        if !profile.isMobile { return profile.origin }
        let identity = SHA256.hash(data: Data((profile.origin + "\u{0}" + profile.apiKey + "\u{0}" + profile.clientSecret).utf8))
            .map { String(format: "%02x", $0) }.joined()

        let tunnel: MobileTunnel = try poolQueue.sync {
            if let current = pool[identity] {
                order.removeAll { $0 == identity }
                order.append(identity)
                return current
            }
            let created = try MobileTunnel(profile)
            pool[identity] = created
            order.append(identity)
            while order.count > maximumTunnels {
                let expired = order.removeFirst()
                if expired != identity, let old = pool.removeValue(forKey: expired) { old.shutdown() }
            }
            return created
        }
        do { return try await tunnel.localOrigin() }
        catch {
            poolQueue.sync { if pool[identity] === tunnel { pool.removeValue(forKey: identity); order.removeAll { $0 == identity } } }
            throw error
        }
    }

    private func localOrigin() async throws -> String {
        try await withCheckedThrowingContinuation { continuation in
            queue.async { [self] in
                if stopped { continuation.resume(throwing: URLError(.cannotConnectToHost)) }
                else if let originValue { continuation.resume(returning: originValue) }
                else { waiters.append(continuation) }
            }
        }
    }

    private func listenerState(_ state: NWListener.State) {
        switch state {
        case .ready:
            guard !stopped else { return }
            guard let port = listener.port else { failListener(); return }
            originValue = "https://127.0.0.1:" + String(port.rawValue)
            TarsDiagnostics.record(.loopbackReady)
            let ready = waiters
            waiters.removeAll()
            ready.forEach { $0.resume(returning: originValue!) }
        case .failed(_):
            TarsDiagnostics.record(.loopbackFailed)
            failListener()
        case .cancelled:
            if !stopped { failListener() }
        default:
            break
        }
    }

    private func enqueue(_ connection: NWConnection) {
        guard !stopped else { connection.cancel(); return }
        guard pending.count < 8 else { connection.cancel(); return }
        pending.append(connection)
        queue.asyncAfter(deadline: .now()+8) { [weak self, weak connection] in
            guard let self, let connection, let index = self.pending.firstIndex(where: { $0 === connection }) else { return }
            self.pending.remove(at: index); connection.cancel()
        }
        drain()
    }

    private func drain() {
        // A normal API session uses one reusable connection. Permit a second
        // for an explicit probe or a connection being replaced by URLSession.
        guard !stopped, bridges.count < 2, !pending.isEmpty else { return }
        let connection = pending.removeFirst()
        let next = Bridge(request: edgeRequest, local: connection, queue: queue) { [weak self] completed in
            guard let self else { return }
            self.bridges.removeAll { $0 === completed }
            self.drain()
        }
        bridges.append(next)
        next.start()
    }

    private func failListener() {
        guard !stopped else { return }
        stopped = true
        listener.cancel()
        pending.forEach { $0.cancel() }
        pending.removeAll()
        let active = bridges; bridges.removeAll()
        active.forEach { $0.stop() }
        originValue = nil
        let failed = waiters
        waiters.removeAll()
        failed.forEach { $0.resume(throwing: URLError(.cannotConnectToHost)) }
    }

    private func shutdown() { queue.async { [self] in failListener() } }

    private final class Bridge {
        private let local: NWConnection
        private let queue: DispatchQueue
        private let completed: (Bridge) -> Void
        private let edge: URLSession
        private let channel: URLSessionWebSocketTask
        private var closed = false

        init(request: URLRequest, local: NWConnection, queue: DispatchQueue, completed: @escaping (Bridge) -> Void) {
            self.local = local
            self.queue = queue
            self.completed = completed
            let configuration = URLSessionConfiguration.ephemeral
            configuration.httpCookieStorage = nil
            configuration.urlCache = nil
            configuration.waitsForConnectivity = false
            let session = URLSession(configuration: configuration, delegate: NoRedirect(edge: true), delegateQueue: nil)
            edge = session
            channel = session.webSocketTask(with: request)
            channel.maximumMessageSize = 131072
        }

        func start() {
            local.stateUpdateHandler = { [weak self] state in
                guard let self else { return }
                switch state {
                case .ready:
                    channel.resume()
                    readLocal()
                    readEdge()
                case .failed(_), .cancelled:
                    finish()
                default:
                    break
                }
            }
            local.start(queue: queue)
        }

        func stop() { finish() }

        private func readLocal() {
            guard !closed else { return }
            local.receive(minimumIncompleteLength: 1, maximumLength: 16384) { [weak self] data, _, complete, error in
                guard let self else { return }
                guard error == nil, let data, !data.isEmpty else {
                    if error != nil { TarsDiagnostics.record(.localReadError) }
                    finish()
                    return
                }
                channel.send(.data(data)) { [weak self] error in
                    guard let self else { return }
                    queue.async {
                        if error != nil || complete {
                            if error != nil { TarsDiagnostics.record(.edgeSendError) }
                            self.finish()
                        } else { self.readLocal() }
                    }
                }
            }
        }

        private func readEdge() {
            guard !closed else { return }
            channel.receive { [weak self] result in
                guard let self else { return }
                queue.async {
                    guard !self.closed else { return }
                    guard case .success(.data(let data)) = result else {
                        TarsDiagnostics.record(.edgeReadError)
                        self.finish()
                        return
                    }
                    self.local.send(content: data, completion: .contentProcessed { [weak self] error in
                        guard let self else { return }
                        self.queue.async {
                            if error != nil {
                                TarsDiagnostics.record(.localWriteError)
                                self.finish()
                            } else { self.readEdge() }
                        }
                    })
                }
            }
        }

        private func finish() {
            guard !closed else { return }
            closed = true
            TarsDiagnostics.record(.tunnelClosed)
            local.stateUpdateHandler = nil
            local.cancel()
            channel.cancel(with: .goingAway, reason: nil)
            edge.invalidateAndCancel()
            completed(self)
        }
    }
}
