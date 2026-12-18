import Foundation
import SwiftUI
import UniformTypeIdentifiers

// Fixed event names; no request URLs, headers, certificates or exception text.
enum TarsDiagnostics {
    enum Event:String {
        case appProbe, loopbackReady, loopbackFailed, edgeOpen, edgeClose, edgeError, localReadError, edgeReadError, edgeSendError, localWriteError, tunnelClosed, tlsChallenge, tlsContextRejected, tlsPinRejected, tlsPolicyRejected, tlsAnchorRejected, tlsEvaluationRejected, tlsVerified, httpStatus, requestError
    }
    private static let lock=NSLock()
    private static let key="tars.diagnostics.v1"
    static func record(_ event:Event, code:Int=0) {
        lock.lock();defer{lock.unlock()}
        var lines=UserDefaults.standard.stringArray(forKey:key) ?? []
        lines.append(ISO8601DateFormatter().string(from:Date())+" "+event.rawValue+" code="+String(code))
        if lines.count>240 {lines.removeFirst(lines.count-240)}
        UserDefaults.standard.set(lines,forKey:key)
    }
    static func snapshot()->String {
        lock.lock();defer{lock.unlock()}
        return (UserDefaults.standard.stringArray(forKey:key) ?? []).joined(separator:"\n")
    }
}
struct TarsDiagnosticDocument:FileDocument {
    static var readableContentTypes:[UTType]{[.plainText]}
    var text:String
    init(text:String){self.text=text}
    init(configuration:ReadConfiguration)throws{
        text=String(data:configuration.file.regularFileContents ?? Data(),encoding:.utf8) ?? ""
    }
    func fileWrapper(configuration:WriteConfiguration)throws->FileWrapper{
        FileWrapper(regularFileWithContents:Data(text.utf8))
    }
}
struct TarsDiagnosticsView:View {
    @State private var exporting=false
    @State private var document=TarsDiagnosticDocument(text:"")
    @State private var exportStatus=""
    var body:some View{
        VStack(alignment:.leading){
            TimelineView(.periodic(from:.now,by:1)){_ in
                let log=TarsDiagnostics.snapshot()
                ScrollView{Text(log.isEmpty ? "Sin eventos registrados":log)
                    .font(.system(.caption,design:.monospaced)).textSelection(.enabled)
                    .frame(maxWidth:.infinity,alignment:.leading).padding()}
            }
            if !exportStatus.isEmpty{Text(exportStatus).font(.caption)}
            Button("Exportar diagnóstico TXT"){document=TarsDiagnosticDocument(text:TarsDiagnostics.snapshot());exporting=true}
                .buttonStyle(.borderedProminent).padding()
        }
        .navigationTitle("TARS Diagnóstico")
        .fileExporter(isPresented:$exporting,document:document,contentType:.plainText,defaultFilename:"tars-diagnostico"){result in
            switch result{case .success:exportStatus="Diagnóstico exportado";case .failure:exportStatus="No se pudo exportar"}
        }
    }
}
