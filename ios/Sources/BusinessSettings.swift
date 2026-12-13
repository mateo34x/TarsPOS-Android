import SwiftUI
import PhotosUI
import MapKit

struct BusinessSettingsView: View {
    @EnvironmentObject var pos: POS
    @State private var profile: JSON = [:]
    @State private var error = ""
    @State private var saving = false
    @State private var photo: PhotosPickerItem?
    @State private var upload: Data?
    @State private var closing = ""

    var body: some View {
        Form {
            if profile.isEmpty {
                if error.isEmpty { ProgressView() }
                else { Button("Volver a consultar") { Task { await load() } } }
            } else {
                Section("Identidad comercial") {
                    TextField("Nombre", text: field("name"))
                    TextField("Dirección", text: field("address"), axis: .vertical)
                    TextField("Teléfono", text: field("phone")).keyboardType(.phonePad)
                    TextField("WhatsApp público", text: field("whatsapp")).keyboardType(.phonePad)
                    Text("El número público es independiente de la cuenta vinculada.").font(.footnote)
                    if let bytes = upload ?? Data(base64Encoded: profile.str("logo")),
                       let image = UIImage(data: bytes) {
                        Image(uiImage: image).resizable().scaledToFit().frame(maxHeight: 96)
                            .accessibilityLabel("Logotipo del negocio")
                    }
                    PhotosPicker("Elegir logotipo", selection: $photo, matching: .images)
                }
                Section("Atención y entrega") {
                    TextField("Horario de atención", text: field("hours"), axis: .vertical)
                    Toggle("Recogida", isOn: flag("pickup"))
                    Toggle("Domicilio", isOn: flag("delivery"))
                    let current = pos.dashboard.obj("businessService")
                    LabeledContent("Estado", value: current.flag("open") ? "Abierto" : "Cerrado")
                    if pos.mode == "real" {
                        TextField("Mensaje de cierre", text: $closing, axis: .vertical)
                        ConfirmAction(title: current.flag("open") ? "Cerrar negocio" : "Abrir negocio", path: "action",
                                      payload: ["action":"businessService","open":!current.flag("open"),"message":closing.isEmpty ? current.str("message") : closing])
                    }
                    Button("Guardar negocio") { Task { await save() } }.disabled(saving)
                }
                Section("Operación") {
                    NavigationLink("Configuración de domicilios") { DeliverySettingsView() }
                    NavigationLink("Menú, mensajes y datos bancarios") { MenuSettings() }
                    NavigationLink("Impresora") { PrinterModeView() }
                }
            }
            if !error.isEmpty { Text(error).foregroundStyle(.orange) }
        }
        .navigationTitle("Configuración del negocio")
        .task { await load() }
        .task(id: photo) {
            guard let data = try? await photo?.loadTransferable(type: Data.self), !Task.isCancelled else { return }
            let converted = await Task.detached(priority: .userInitiated) { jpeg(data,maxBytes:1_000_000) }.value
            guard !Task.isCancelled else { return }
            upload = converted
            if converted == nil { error = "No se pudo leer el logotipo." }
        }
    }

    private func field(_ key: String) -> Binding<String> {
        Binding(get: { profile.str(key) }, set: { profile[key] = $0 })
    }

    private func flag(_ key: String) -> Binding<Bool> {
        Binding(get: { profile.flag(key) }, set: { profile[key] = $0 })
    }

    private func load() async {
        do { profile = try await pos.request("business-settings"); error = "" }
        catch { self.error = error.localizedDescription }
    }

    private func save() async {
        guard !saving else { return }
        saving = true
        defer { saving = false }
        var payload = profile
        payload.removeValue(forKey: "open")
        if let upload { payload["logo"] = upload.base64EncodedString() }
        do {
            profile = try await pos.request("business-settings",payload)
            upload = nil
            error = ""
            pos.notice = "Configuración guardada"
            await pos.refresh()
        } catch { self.error = error.localizedDescription }
    }
}

struct DeliverySettingsView: View {
    @EnvironmentObject var pos: POS
    @State private var config: JSON = [:]
    @State private var values: [String:String] = [:]
    @State private var mode = "manual"
    @State private var days: Set<Int> = []
    @State private var key = ""
    @State private var destLat = ""
    @State private var destLng = ""
    @State private var message = ""
    @State private var busy = false
    @State private var pickOrigin = false

    private let numbers = [("lat","Latitud"),("lng","Longitud"),("base","Tarifa base (COP)"),
                           ("included","Kilómetros incluidos"),("per","Precio por kilómetro (COP)"),("max","Cobertura máxima (km)")]
    private let labels = ["Dom","Lun","Mar","Mié","Jue","Vie","Sáb"]

    var body: some View {
        Form {
            if config.isEmpty {
                if busy { ProgressView() } else { Button("Consultar configuración") { Task { await load() } } }
            } else {
                Section("Modo y origen") {
                    Picker("Modo", selection: $mode) { Text("Manual").tag("manual"); Text("Automático").tag("auto") }
                    SecureField(config.flag("keyConfigured") ? "Nueva clave Geoapify (opcional)" : "Clave Geoapify", text: $key)
                        .textInputAutocapitalization(.never).autocorrectionDisabled()
                    TextField("Dirección de origen", text: value("origin"))
                    ForEach(numbers, id: \.0) { item in TextField(item.1,text:value(item.0)).keyboardType(.numbersAndPunctuation) }
                    Button("Seleccionar origen en el mapa") { pickOrigin = true }
                }
                Section("Recargos") {
                    TextField("Recargo (COP)",text:value("surcharge")).keyboardType(.numberPad)
                    TextField("Distancia mínima (km)",text:value("surchargeKm")).keyboardType(.decimalPad)
                    TextField("Desde · HH:mm",text:value("surchargeStart"))
                    TextField("Hasta · HH:mm",text:value("surchargeEnd"))
                    ForEach(labels.indices,id:\.self) { day in
                        Toggle(labels[day],isOn:Binding(get:{days.contains(day)},set:{on in if on { days.insert(day) } else { days.remove(day) }}))
                    }
                }
                Section("Cotización de prueba") {
                    Text("Las pruebas usan los ajustes guardados y no modifican pedidos.").font(.footnote)
                    TextField("Latitud de destino", text: $destLat).keyboardType(.numbersAndPunctuation)
                    TextField("Longitud de destino", text: $destLng).keyboardType(.numbersAndPunctuation)
                    Button("Probar conexión") { Task { await simulate(atOrigin: true) } }
                    Button("Simular cotización") { Task { await simulate(atOrigin: false) } }
                }
                Section { Button("Guardar tarifas") { Task { await save() } } }
            }
            if !message.isEmpty { Text(message).font(.footnote) }
        }
        .disabled(busy)
        .navigationTitle("Configuración de domicilios")
        .task { await load() }
        .sheet(isPresented:$pickOrigin) {
            DeliveryMap(lat: number(values["lat"]), lng: number(values["lng"])) { point in
                values["lat"] = String(format:"%.7f",point.latitude)
                values["lng"] = String(format:"%.7f",point.longitude)
                pickOrigin = false
            }
        }
    }

    private func number(_ value: String?) -> Double? {
        Double((value ?? "").replacingOccurrences(of:",",with:"."))
    }
    private func value(_ key: String) -> Binding<String> {
        Binding(get:{values[key] ?? ""},set:{values[key]=$0})
    }
    private func assign(_ result: JSON) {
        config = result
        mode = result.str("mode","manual")
        days = Set(result["surchargeDays"] as? [Int] ?? [])
        for field in ["lat","lng","base","included","per","max","surcharge","surchargeKm"] {
            values[field] = (result[field] as? NSNumber)?.stringValue ?? ""
        }
        for field in ["origin","surchargeStart","surchargeEnd"] { values[field] = result.str(field) }
        key = ""
    }
    private func load() async {
        busy = true
        defer { busy = false }
        do { assign(try await pos.request("delivery-settings")); message = "" }
        catch { message = error.localizedDescription }
    }
    private func save() async {
        var body: JSON = ["revision":config.num("revision"),"mode":mode,"key":key,"surchargeDays":days.sorted()]
        for field in ["origin","surchargeStart","surchargeEnd"] { body[field] = values[field] ?? "" }
        for field in ["base","included","per","max","surcharge","surchargeKm"] {
            guard let amount = number(values[field]), amount.isFinite else { message = "Revisa las tarifas y distancias."; return }
            body[field] = amount
        }
        for field in ["lat","lng"] {
            if (values[field] ?? "").isEmpty { body[field] = NSNull() }
            else if let coordinate = number(values[field]), coordinate.isFinite { body[field] = coordinate }
            else { message = "Revisa las coordenadas."; return }
        }
        busy = true
        defer { busy = false }
        do { assign(try await pos.request("delivery-settings",body)); message = "Tarifas guardadas para las próximas cotizaciones." }
        catch { message = error.localizedDescription }
    }
    private func simulate(atOrigin: Bool) async {
        let lat = atOrigin ? config["lat"] as? Double : number(destLat)
        let lng = atOrigin ? config["lng"] as? Double : number(destLng)
        guard let lat,let lng,lat.isFinite,lng.isFinite else { message = "Indica coordenadas válidas y guarda la configuración."; return }
        busy = true
        defer { busy = false }
        do {
            let result = try await pos.request("delivery-simulate",["lat":lat,"lng":lng,"probe":atOrigin])
            if result.flag("available") {
                let km = (result["km"] as? NSNumber)?.stringValue ?? "0"
                message = atOrigin ? "Geoapify disponible." : "\(km) km · \(money(result.num("fee"))) · Recargo \(money(result.num("surcharge")))"
            } else { message = result.str("message") }
        } catch { message = error.localizedDescription }
    }
}

private struct DeliveryMap: View {
    @State private var region: MKCoordinateRegion
    let choose: (CLLocationCoordinate2D) -> Void

    init(lat: Double?, lng: Double?, choose: @escaping (CLLocationCoordinate2D) -> Void) {
        _region = State(initialValue:MKCoordinateRegion(
            center: CLLocationCoordinate2D(latitude: lat ?? 0,longitude: lng ?? 0),
            span: MKCoordinateSpan(latitudeDelta: lat == nil ? 60 : 0.02,longitudeDelta: lng == nil ? 60 : 0.02)))
        self.choose = choose
    }

    var body: some View {
        VStack(spacing: 16) {
            ZStack {
                Map(coordinateRegion: $region)
                Image(systemName:"mappin.circle.fill").font(.largeTitle).foregroundStyle(.orange)
                    .allowsHitTesting(false).accessibilityHidden(true)
            }
            Button("Usar centro del mapa") { choose(region.center) }.buttonStyle(.borderedProminent)
            Text("Mueve el mapa hasta el establecimiento.").font(.footnote)
        }.padding(.bottom)
    }
}
