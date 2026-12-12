import Foundation

enum OperationalAlert: String, CaseIterable {
    case order, message, attention, transfer, disconnected, whatsapp

    var title: String {
        switch self {
        case .order: return "Hay pedidos nuevos"
        case .message: return "Hay mensajes nuevos"
        case .attention: return "Hay solicitudes de atención"
        case .transfer: return "Hay transferencias pendientes"
        case .disconnected: return "Servidor sin conexión"
        case .whatsapp: return "WhatsApp sin conexión"
        }
    }
}

struct OperationalSnapshot {
    let orders: Set<String>
    let messages: Set<String>
    let attention: Set<String>
    let transfers: Set<String>
    let online: Bool

    func changes(since previous: Self) -> [OperationalAlert] {
        var alerts: [OperationalAlert] = []
        if !orders.isSubset(of: previous.orders) { alerts.append(.order) }
        if !messages.isSubset(of: previous.messages) { alerts.append(.message) }
        if !attention.isSubset(of: previous.attention) { alerts.append(.attention) }
        if !transfers.isSubset(of: previous.transfers) { alerts.append(.transfer) }
        if previous.online && !online { alerts.append(.whatsapp) }
        return alerts
    }
}
