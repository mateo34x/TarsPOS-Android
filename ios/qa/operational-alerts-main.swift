import Foundation

let baseline = OperationalSnapshot(orders: ["one"], messages: [], attention: [], transfers: [], online: true)
let updated = OperationalSnapshot(orders: ["one", "two"], messages: [], attention: ["two"], transfers: ["two"], online: false)
precondition(baseline.changes(since: baseline).isEmpty)
precondition(updated.changes(since: baseline) == [.order, .attention, .transfer, .whatsapp])
precondition(baseline.changes(since: updated).isEmpty)
precondition(OperationalAlert.allCases.allSatisfy { !$0.title.isEmpty })
print("Operational alert tests passed")
