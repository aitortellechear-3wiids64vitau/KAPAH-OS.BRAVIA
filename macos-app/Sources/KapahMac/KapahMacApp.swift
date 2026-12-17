import SwiftUI

struct ChatEntry: Identifiable {
    let id = UUID()
    let role: String
    let text: String
}

@MainActor
final class KapahMacViewModel: ObservableObject {
    @AppStorage("kapah_backend_url") var backendUrl: String = "http://127.0.0.1:3000"
    @AppStorage("kapah_ai_provider") var aiProvider: String = "gemini"
    @AppStorage("kapah_ai_model") var aiModel: String = "gemini-4-hydrogen"
    @AppStorage("kapah_remember_prefs") var rememberPreferences: Bool = true

    @Published var messages: [ChatEntry] = [
        ChatEntry(role: "KAPAH", text: "Sistema KAPAH OS para MacBook Pro listo. Conecta con el backend local para consultar agenda, tareas e IA.")
    ]
    @Published var syncSummary: MacSyncSummary?
    @Published var isBusy = false
    @Published var errorText: String?

    func refreshSync() async {
        errorText = nil
        do {
            syncSummary = try await KapahMacClient.fetchSync(baseUrl: backendUrl)
        } catch {
            errorText = "Sin conexión con backend (\(backendUrl)): \(error.localizedDescription)"
        }
    }

    func sendMessage(_ raw: String, media: MediaPermissionsManager) async {
        let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !trimmed.isEmpty else { return }
        messages.append(ChatEntry(role: "Aitor", text: trimmed))
        isBusy = true
        errorText = nil
        defer { isBusy = false }

        do {
            let res = try await KapahMacClient.sendChat(baseUrl: backendUrl, message: trimmed)
            messages.append(ChatEntry(role: "KAPAH", text: res.reply))
            media.speakSpanish(res.reply)
        } catch {
            errorText = error.localizedDescription
        }
    }

    func savePreferences() async {
        errorText = nil
        do {
            try await KapahMacClient.updatePreferences(
                baseUrl: backendUrl,
                aiProvider: aiProvider,
                aiModel: aiModel,
                rememberPreferences: rememberPreferences
            )
            await refreshSync()
        } catch {
            errorText = error.localizedDescription
        }
    }
}

@main
struct KapahMacApp: App {
    @StateObject private var vm = KapahMacViewModel()
    @StateObject private var media = MediaPermissionsManager()

    var body: some Scene {
        WindowGroup("KAPAH OS — MacBook Pro M1 Pro") {
            MacContentView(vm: vm, media: media)
                .frame(minWidth: 960, minHeight: 620)
                .preferredColorScheme(.dark)
        }
    }
}

struct MacContentView: View {
    @ObservedObject var vm: KapahMacViewModel
    @ObservedObject var media: MediaPermissionsManager
    @State private var inputText = ""
    @State private var selectedTab = 0

    var body: some View {
        VStack(spacing: 0) {
            HStack {
                Text("KAPAH OS · macOS")
                    .font(.headline.bold())
                    .foregroundColor(Color(red: 0.13, green: 0.83, blue: 0.93))
                Spacer()
                if media.isListening {
                    Text("MICRÓFONO ACTIVO")
                        .font(.caption.monospaced())
                        .foregroundColor(.cyan)
                }
                if media.cameraTestActive {
                    Text("CÁMARA ACTIVA")
                        .font(.caption.monospaced())
                        .foregroundColor(.green)
                }
                Picker("", selection: $selectedTab) {
                    Text("Asistente").tag(0)
                    Text("Agenda y Clima").tag(1)
                    Text("Hardware").tag(2)
                    Text("Preferencias").tag(3)
                }
                .pickerStyle(.segmented)
                .frame(width: 420)
            }
            .padding()
            .background(Color(red: 0.02, green: 0.04, blue: 0.07))

            if let err = vm.errorText ?? media.mediaError {
                Text(err)
                    .font(.callout)
                    .foregroundColor(.red)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal)
                    .padding(.vertical, 6)
                    .background(Color.red.opacity(0.12))
            }

            Divider()

            Group {
                switch selectedTab {
                case 0: assistantTab
                case 1: summaryTab
                case 2: hardwareTab
                default: preferencesTab
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(Color(red: 0.02, green: 0.04, blue: 0.07))
        .task { await vm.refreshSync() }
    }

    private var assistantTab: some View {
        VStack(spacing: 12) {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 10) {
                    ForEach(vm.messages) { msg in
                        VStack(alignment: .leading, spacing: 4) {
                            Text(msg.role)
                                .font(.caption.bold())
                                .foregroundColor(msg.role == "Aitor" ? .blue : .cyan)
                            Text(msg.text)
                                .textSelection(.enabled)
                        }
                        .padding(10)
                        .frame(maxWidth: .infinity, alignment: .leading)
                        .background(Color(red: 0.05, green: 0.08, blue: 0.14))
                        .cornerRadius(8)
                    }
                }
                .padding()
            }

            HStack(spacing: 8) {
                TextField("Escribe o dicta tu consulta a KAPAH...", text: $inputText)
                    .textFieldStyle(.roundedBorder)
                    .onSubmit {
                        let txt = inputText
                        inputText = ""
                        Task { await vm.sendMessage(txt, media: media) }
                    }

                Button(media.isListening ? "Detener voz" : "Dictar") {
                    if media.isListening {
                        media.stopDictation()
                    } else {
                        media.startDictation { transcript in
                            inputText = transcript
                            Task { await vm.sendMessage(transcript, media: media) }
                        }
                    }
                }

                Button(vm.isBusy ? "Procesando..." : "Enviar") {
                    let txt = inputText
                    inputText = ""
                    Task { await vm.sendMessage(txt, media: media) }
                }
                .disabled(vm.isBusy || inputText.trimmingCharacters(in: .whitespaces).isEmpty)
            }
            .padding()
        }
    }

    private var summaryTab: some View {
        VStack(alignment: .leading, spacing: 14) {
            HStack {
                Text("Resumen sincronizado")
                    .font(.title3.bold())
                Spacer()
                Button("Actualizar") { Task { await vm.refreshSync() } }
            }
            if let s = vm.syncSummary {
                if let w = s.weather {
                    Text(w.online ? "Clima \(w.city): \(w.temperatureC ?? 0, specifier: "%.1f")°C · \(w.conditionLabel)" : w.conditionLabel)
                        .foregroundColor(.cyan)
                }
                Text("Tareas pendientes: \(s.tasks.filter { $0.status != "completed" }.count)")
                ForEach(s.tasks.prefix(6)) { t in
                    Text("• [\(t.priority)] \(t.title)")
                        .font(.callout)
                }
                Divider()
                Text("Objetivos activos: \(s.goals.count)")
                ForEach(s.goals.prefix(4)) { g in
                    Text("• \(g.title) (\(g.progress)%)")
                        .font(.callout)
                }
            } else {
                Text("Pulsa Actualizar cuando el servidor KAPAH esté ejecutándose en \(vm.backendUrl).")
                    .foregroundColor(.secondary)
            }
            Spacer()
        }
        .padding()
    }

    private var hardwareTab: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Permisos macOS (Cámara y Micrófono)")
                .font(.title3.bold())
            Text(media.hardwareSummary)
                .foregroundColor(.cyan)
            Text("Micrófono: \(media.micAuthorized ? "Autorizado" : "No autorizado") · Voz macOS: \(media.speechAuthorized ? "Autorizada" : "Pendiente") · Cámara: \(media.cameraAuthorized ? "Autorizada" : "No autorizada")")
            HStack(spacing: 12) {
                Button("Solicitar Micrófono y Voz") {
                    Task { await media.requestMicrophoneAndSpeech() }
                }
                Button("Solicitar Cámara") {
                    Task { await media.requestCamera() }
                }
                Button(media.cameraTestActive ? "Apagar Cámara" : "Probar Cámara") {
                    media.toggleCameraHardwareCheck()
                }
            }
            Spacer()
        }
        .padding()
    }

    private var preferencesTab: some View {
        Form {
            TextField("URL del Backend KAPAH", text: $vm.backendUrl)
            Picker("Proveedor IA", selection: $vm.aiProvider) {
                Text("Google Gemini (Nivel gratuito)").tag("gemini")
                Text("Groq (Capa gratuita)").tag("groq")
                Text("OpenRouter (:free)").tag("openrouter")
            }
            TextField("Modelo IA", text: $vm.aiModel)
            Toggle("Recordar preferencias y memorias", isOn: $vm.rememberPreferences)
            Text("Las claves API nunca se almacenan en esta app .app; permanecen en el servidor backend.")
                .font(.caption)
                .foregroundColor(.secondary)
            Button("Guardar y Sincronizar") {
                Task { await vm.savePreferences() }
            }
        }
        .padding()
    }
}
