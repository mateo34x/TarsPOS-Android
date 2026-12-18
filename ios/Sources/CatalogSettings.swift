import SwiftUI
import PhotosUI
import UIKit
import CryptoKit
import ImageIO

private enum CatalogPhotoStore {
    private static var directory: URL {
        let root = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
            .appendingPathComponent("TARSCatalogPhotos", isDirectory: true)
        try? FileManager.default.createDirectory(at: root, withIntermediateDirectories: true, attributes: nil)
        return root
    }

    static func key(scope: String, index: Int) -> String {
        SHA256.hash(data: Data((scope + "|" + String(index)).utf8))
            .map { String(format: "%02x", $0) }.joined()
    }

    static func url(scope: String, index: Int) -> URL {
        directory.appendingPathComponent(key(scope: scope, index: index) + ".jpg")
    }

    static func data(scope: String, index: Int) -> Data? {
        try? Data(contentsOf: url(scope: scope, index: index), options: [.mappedIfSafe])
    }

    static func save(_ data: Data, scope: String, index: Int) throws {
        try data.write(to: url(scope: scope, index: index), options: [.atomic, .completeFileProtection])
    }

    static func remove(scope: String, index: Int) {
        try? FileManager.default.removeItem(at: url(scope: scope, index: index))
    }
}

private func catalogJPEG(_ raw: Data, maxBytes: Int = 1_000_000) -> Data? {
    guard raw.count <= 40_000_000,
          let source = CGImageSourceCreateWithData(raw as CFData, nil),
          let thumbnail = CGImageSourceCreateThumbnailAtIndex(source, 0, [
            kCGImageSourceCreateThumbnailFromImageAlways: true,
            kCGImageSourceThumbnailMaxPixelSize: 1200,
            kCGImageSourceCreateThumbnailWithTransform: true
          ] as CFDictionary) else { return nil }
    let image = UIImage(cgImage: thumbnail)
    for quality in stride(from: 0.85, through: 0.25, by: -0.1) {
        if let data = image.jpegData(compressionQuality: quality), data.count <= maxBytes { return data }
    }
    return nil
}

struct CatalogPhotoThumbnail: View {
    let index: Int
    let scope: String
    @State private var image: UIImage?

    var body: some View {
        ZStack {
            RoundedRectangle(cornerRadius: 15).fill(TarsTheme.accent.opacity(0.10))
            if let image {
                Image(uiImage: image).resizable().scaledToFill()
            } else {
                Image(systemName: "takeoutbag.and.cup.and.straw.fill")
                    .font(.system(size: 31, weight: .medium)).foregroundStyle(TarsTheme.accent)
            }
        }
        .frame(width: 58, height: 58)
        .clipShape(RoundedRectangle(cornerRadius: 15))
        .onAppear { reload() }
        .onChange(of: scope) { _ in reload() }
    }

    private func reload() {
        image = CatalogPhotoStore.data(scope: scope, index: index).flatMap(UIImage.init(data:))
    }
}

private struct CatalogEditorSeed: Identifiable {
    let id = UUID()
    let index: Int?
    let appendedIndex: Int
    let revision: Int
    let name: String
    let price: Int
    let scope: String
}

struct CatalogSettings: View {
    @EnvironmentObject var pos: POS
    @State private var editor: CatalogEditorSeed?
    private struct Removal { let index: Int; let revision: Int; let scope: String }
    @State private var removal: Removal?
    @State private var photoRevision = UUID()

    private var products: [JSON] { pos.dashboard.rows("products") }
    private var active: [Int] { products.indices.filter { products[$0]["active"] as? Bool ?? true } }
    private let columns = [GridItem(.adaptive(minimum: 155), spacing: 10)]

    var body: some View {
        ZStack(alignment: .bottomTrailing) {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Text("Catálogo compartido con Android y WhatsApp. Las fotos se guardan de forma privada en este dispositivo, igual que en Android.")
                        .font(.footnote).foregroundStyle(TarsTheme.muted)
                    if active.isEmpty {
                        EmptyPanel(icon: "shippingbox", title: "Catálogo vacío", message: "Añade tu primer producto con nombre, precio y fotografía.")
                    } else {
                        LazyVGrid(columns: columns, spacing: 12) {
                            ForEach(active, id: \.self) { index in productCard(index) }
                        }
                    }
                }
                .padding(16).padding(.bottom, 76)
            }
            Button { open(nil) } label: {
                Image(systemName: "plus").font(.system(size: 23, weight: .semibold))
                    .frame(width: 58, height: 58).foregroundStyle(TarsTheme.ink)
                    .background(TarsTheme.accent, in: Circle()).shadow(radius: 8, y: 4)
            }
            .buttonStyle(.plain).padding(18)
            .accessibilityLabel("Añadir producto")
            .disabled(pos.busy || !pos.connected || pos.pendingSale != nil)
        }
        .background(TarsTheme.bg.ignoresSafeArea())
        .navigationTitle("Productos")
        .navigationBarTitleDisplayMode(.inline)
        .sheet(item: $editor) { seed in
            CatalogProductEditor(seed: seed) { photoRevision = UUID() }.environmentObject(pos)
        }
        .confirmationDialog("Retirar producto del catálogo", isPresented: Binding(
            get: { removal != nil }, set: { if !$0 { removal = nil } }
        ), titleVisibility: .visible) {
            Button("Eliminar", role: .destructive) {
                guard let selected = removal, selected.scope == pos.localCatalogScope, pos.connected, !pos.busy, pos.pendingSale == nil else { removal = nil; return }
                removal = nil
                let index = selected.index, revision = selected.revision
                Task {
                    if await pos.send("action", ["action":"catalog", "operation":"delete", "index":index, "revision":revision]) {
                        CatalogPhotoStore.remove(scope: selected.scope, index: index)
                        photoRevision = UUID()
                    }
                }
            }
            Button("Cancelar", role: .cancel) { removal = nil }
        } message: {
            Text("Desaparece de los catálogos nuevos, pero se conserva en el historial de pedidos.")
        }
    }

    private func productCard(_ index: Int) -> some View {
        let product = products[index]
        return VStack(alignment: .leading, spacing: 9) {
            ZStack {
                RoundedRectangle(cornerRadius: 18).fill(TarsTheme.accent.opacity(0.10))
                if let bytes = CatalogPhotoStore.data(scope: pos.localCatalogScope, index: index), let image = UIImage(data: bytes) {
                    Image(uiImage: image).resizable().scaledToFill()
                } else {
                    Image(systemName: "takeoutbag.and.cup.and.straw.fill")
                        .font(.system(size: 48, weight: .light)).foregroundStyle(TarsTheme.accent)
                }
            }
            .id(photoRevision)
            .frame(maxWidth: .infinity).aspectRatio(1.18, contentMode: .fit)
            .clipShape(RoundedRectangle(cornerRadius: 18))
            Text(product.str("name", "Producto")).font(.headline).lineLimit(2)
            HStack(alignment: .center, spacing: 8) {
                Text(money(product.num("price"))).font(.system(size: 22, weight: .bold, design: .rounded))
                    .minimumScaleFactor(0.65).lineLimit(1)
                Spacer(minLength: 2)
                Button { open(index) } label: {
                    Image(systemName: "pencil").frame(width: 38, height: 38)
                        .background(TarsTheme.accent.opacity(0.13), in: RoundedRectangle(cornerRadius: 11))
                }.buttonStyle(.plain).accessibilityLabel("Editar " + product.str("name"))
                Button { removal = Removal(index: index, revision: pos.dashboard.num("catalogRevision"), scope: pos.localCatalogScope) } label: {
                    Image(systemName: "trash").foregroundStyle(Color(red: 1, green: 0.58, blue: 0.61))
                        .frame(width: 38, height: 38).background(Color.red.opacity(0.10), in: RoundedRectangle(cornerRadius: 11))
                }.buttonStyle(.plain).accessibilityLabel("Eliminar " + product.str("name"))
            }
        }
        .padding(9).background(TarsTheme.surface, in: RoundedRectangle(cornerRadius: 22))
        .overlay { RoundedRectangle(cornerRadius: 22).strokeBorder(.white.opacity(0.07)) }
        .disabled(pos.busy || !pos.connected || pos.pendingSale != nil)
    }

    private func open(_ index: Int?) {
        guard pos.connected, !pos.busy, pos.pendingSale == nil else { return }
        let product = index.map { products[$0] }
        editor = CatalogEditorSeed(index: index, appendedIndex: products.count,
            revision: pos.dashboard.num("catalogRevision"), name: product?.str("name") ?? "",
            price: product?.num("price") ?? 0, scope: pos.localCatalogScope)
    }
}

private struct CatalogProductEditor: View {
    @EnvironmentObject var pos: POS
    @Environment(\.dismiss) private var dismiss
    let seed: CatalogEditorSeed
    let saved: () -> Void
    @State private var name: String
    @State private var price: String
    @State private var picker: PhotosPickerItem?
    @State private var image: Data?
    @State private var imageChanged = false
    @State private var saving = false
    @State private var error = ""

    init(seed: CatalogEditorSeed, saved: @escaping () -> Void) {
        self.seed = seed; self.saved = saved
        _name = State(initialValue: seed.name)
        _price = State(initialValue: seed.price == 0 ? "" : String(seed.price))
        _image = State(initialValue: seed.index.flatMap { CatalogPhotoStore.data(scope: seed.scope, index: $0) })
    }

    private var amount: Int { Int(price) ?? 0 }
    private var valid: Bool {
        name.trimmingCharacters(in: .whitespacesAndNewlines).count >= 2 && (1...10_000_000).contains(amount) && !saving && !pos.busy && pos.connected && pos.pendingSale == nil && pos.localCatalogScope == seed.scope
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    ZStack(alignment: .bottomTrailing) {
                        RoundedRectangle(cornerRadius: 22).fill(TarsTheme.accent.opacity(0.10))
                        if let image, let ui = UIImage(data: image) {
                            Image(uiImage: ui).resizable().scaledToFill()
                        } else {
                            VStack(spacing: 9) {
                                Image(systemName: "icloud.and.arrow.up").font(.system(size: 42, weight: .light))
                                Text("Añadir foto del producto").font(.headline)
                                Text("Toca para elegir una imagen").font(.caption).foregroundStyle(TarsTheme.muted)
                            }.foregroundStyle(TarsTheme.accent)
                        }
                        PhotosPicker(selection: $picker, matching: .images) {
                            Label(image == nil ? "Elegir foto" : "Cambiar foto", systemImage: "photo")
                                .font(.caption.bold()).padding(.horizontal, 12).padding(.vertical, 9)
                                .background(.black.opacity(0.68), in: Capsule())
                        }.padding(12)
                    }
                    .frame(maxWidth: .infinity).frame(height: 210).clipShape(RoundedRectangle(cornerRadius: 22))
                    if image != nil {
                        Button("Eliminar foto", role: .destructive) { image = nil; picker = nil; imageChanged = true }
                    }
                    VStack(alignment: .leading, spacing: 7) {
                        Text("Nombre del producto").font(.caption.bold()).foregroundStyle(TarsTheme.muted)
                        TextField("Ej. Hamburguesa especial", text: $name)
                            .textInputAutocapitalization(.sentences).padding(13)
                            .background(TarsTheme.surface, in: RoundedRectangle(cornerRadius: 14))
                    }
                    VStack(alignment: .leading, spacing: 7) {
                        Text("Precio").font(.caption.bold()).foregroundStyle(TarsTheme.muted)
                        HStack { Text("$"); TextField("0", text: $price).keyboardType(.numberPad); Spacer(); Text("COP").foregroundStyle(TarsTheme.accent) }
                            .font(.title3.bold()).padding(13).background(TarsTheme.surface, in: RoundedRectangle(cornerRadius: 14))
                    }
                    if !error.isEmpty { Text(error).font(.footnote).foregroundStyle(.orange) }
                    Button { Task { await save() } } label: {
                        HStack { if saving { ProgressView() }; Text("Guardar cambios").fontWeight(.bold) }
                            .frame(maxWidth: .infinity).padding(15).foregroundStyle(TarsTheme.ink)
                            .background(TarsTheme.accent, in: RoundedRectangle(cornerRadius: 17))
                    }.buttonStyle(.plain).disabled(!valid).opacity(valid ? 1 : 0.45)
                    Text("La fotografía se conserva protegida por iOS dentro de esta aplicación y no se envía a otros negocios.")
                        .font(.caption).foregroundStyle(TarsTheme.muted)
                }.padding(18)
            }
            .background(TarsTheme.bg.ignoresSafeArea())
            .navigationTitle(seed.index == nil ? "Añadir producto" : "Editar producto")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancelar") { dismiss() }.disabled(saving) } }
            .task(id: picker) {
                guard let raw = try? await picker?.loadTransferable(type: Data.self), !Task.isCancelled else { return }
                let prepared = await Task.detached(priority: .userInitiated) { catalogJPEG(raw) }.value
                if let prepared, !Task.isCancelled { image = prepared; imageChanged = true; error = "" }
                else if !Task.isCancelled { error = "No se pudo preparar la fotografía." }
            }
        }
    }

    private func save() async {
        guard valid, pos.dashboard.num("catalogRevision") == seed.revision else { error = "El catálogo cambió. Vuelve a abrir el producto."; return }
        saving = true; defer { saving = false }
        let unchanged = seed.index != nil && name.trimmingCharacters(in: .whitespacesAndNewlines) == seed.name && amount == seed.price
        let index = unchanged ? (seed.index ?? seed.appendedIndex) : seed.appendedIndex
        let payload: JSON = ["action":"catalog", "operation":seed.index == nil ? "add":"edit",
            "index":seed.index ?? -1, "revision":seed.revision,
            "name":name.trimmingCharacters(in: .whitespacesAndNewlines), "price":amount]
        if !unchanged {
            guard await pos.send("action", payload) else { error = pos.notice; return }
        }
        if (imageChanged || !unchanged), pos.localCatalogScope == seed.scope {
            do {
                if let image { try CatalogPhotoStore.save(image, scope: seed.scope, index: index) }
                else { CatalogPhotoStore.remove(scope: seed.scope, index: index) }
                if let old = seed.index, old != index { CatalogPhotoStore.remove(scope: seed.scope, index: old) }
            } catch { pos.notice = "El producto se guardó, pero no fue posible conservar la foto." }
        }
        saved(); dismiss()
    }
}
