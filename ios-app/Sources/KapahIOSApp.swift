import SwiftUI

struct IOSChatMessage: Identifiable {
    let id = UUID()
    let role: String
    let text: String
    let provider: String?
}

@main
struct KapahIOSApp: App {
    @AppStorage("kapah_ios_backend_url") private var backendUrl = "http://macbook-pro.local:3000"
    @AppStorage("kapah_ios_ai_provider") private var aiProvider = "gemini"
    @AppStorage("kapah_ios_ai_model") private var aiModel = "gemini-4-hydrogen"
    @AppStorage("kapah_ios_remember_prefs") private var rememberPrefs = true
    @AppStorage("kapah_ios_tts_enabled") private var ttsEnabled = true

    @StateObject private var media = IOSMediaManager()
    @State private var sync: IOSSyncSummary?
    @State private var syncError: String?
    @State private var chatMessages: [IOSChatMessage] = []
    @State private var chatInput = ""
    @State private var sendingChat = false
    @State private var aiError: String?

    var body: some Scene {
        WindowGroup {
            TabView {
                todayTab
                    .tabItem {
                        Label("Hoy", systemImage: "clock.fill")
                    }

                brainTab
                    .tabItem {
                        Label("KAPAH Brain", systemImage: "brain.head.profile")
                    }

                hardwareTab
                    .tabItem {
                        Label("Hardware", systemImage: "camera.metering.center.weighted")
                    }

                settingsTab
                    .tabItem {
                        Label("Ajustes", systemImage: "gearshape.fill")
                    }
            }
            .tint(.cyan)
            .preferredColorScheme(.dark)
            .task {
                await refreshSync()
            }
        }
    }

    private var todayTab: some View {
        NavigationStack {
            List {
                Section {
                    HStack {
                        VStack(alignment: .leading, spacing: 4) {
                            Text(Date(), style: .time)
                                .font(.system(size: 36, weight: .bold, design: .monospaced))
                                .foregroundStyle(.cyan)
                            Text(Date(), style: .date)
                                .font(.subheadline)
                                .foregroundStyle(.secondary)
                        }
                        Spacer()
                        if let weather = sync?.weather {
                            VStack(alignment: .trailing) {
                                Text(weather.online && weather.temperatureC != nil ? "\(Int(weather.temperatureC!.rounded())) °C" : "Sin clima")
                                    .font(.title2.monospacedDigit().bold())
                                Text(weather.conditionLabel)
                                    .font(.caption)
                                    .foregroundStyle(.secondary)
                            }
                        }
                    }
                    .padding(.vertical, 6)
                }

                if let syncError {
                    Section("Conexión") {
                        Label(syncError, systemImage: "wifi.exclamationmark")
                            .foregroundStyle(.orange)
                    }
                }

                Section("Tareas pendientes") {
                    if let tasks = sync?.tasks.filter({ $0.status != "completed" }), !tasks.isEmpty {
                        ForEach(tasks.prefix(5)) { task in
                            Label(task.title, systemImage: "circle")
                        }
                    } else {
                        Text("No hay tareas pendientes o backend desconectado.")
                            .foregroundStyle(.secondary)
                    }
                }

                Section("Objetivos") {
                    if let goals = sync?.goals, !goals.isEmpty {
                        ForEach(goals.prefix(4)) { goal in
                            HStack {
                                Text(goal.title)
                                Spacer()
                                Text("\(goal.progress)%")
                                    .font(.caption.monospacedDigit())
                                    .foregroundStyle(.cyan)
                            }
                        }
                    } else {
                        Text("Sin objetivos sincronizados.")
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .navigationTitle("KAPAH · \(sync?.operatorName ?? "iPhone")")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button {
                        Task { await refreshSync() }
                    } label: {
                        Image(systemName: "arrow.clockwise")
                    }
                }
            }
        }
    }

    private var brainTab: some View {
        NavigationStack {
            VStack(spacing: 12) {
                if media.isListening || media.isSpeaking {
                    HStack(spacing: 8) {
                        Image(systemName: media.isListening ? "mic.fill" : "speaker.wave.2.fill")
                        Text(media.isListening ? "Micrófono escuchando..." : "KAPAH hablando...")
                            .font(.caption.bold())
                    }
                    .padding(.horizontal, 12)
                    .padding(.vertical, 6)
                    .background(.red.opacity(0.25), in: Capsule())
                    .foregroundStyle(.red)
                }

                if let aiError {
                    Text(aiError)
                        .font(.caption)
                        .foregroundStyle(.red)
                        .padding(.horizontal)
                }

                ScrollView {
                    LazyVStack(alignment: .leading, spacing: 10) {
                        if chatMessages.isEmpty {
                            Text("Pregunta a KAPAH Brain por texto o dictado por voz. Nunca simula respuestas si la IA o el servidor no están conectados.")
                                .font(.footnote)
                                .foregroundStyle(.secondary)
                                .padding()
                        }
                        ForEach(chatMessages) { msg in
                            VStack(alignment: .leading, spacing: 4) {
                                Text(msg.role == "user" ? "Tú" : "KAPAH (\(msg.provider ?? aiProvider))")
                                    .font(.caption2)
                                    .foregroundStyle(msg.role == "user" ? .blue : .cyan)
                                Text(msg.text)
                                    .font(.body)
                            }
                            .padding(12)
                            .frame(maxWidth: .infinity, alignment: .leading)
                            .background(msg.role == "user" ? Color.blue.opacity(0.18) : Color.secondary.opacity(0.15))
                            .clipShape(RoundedRectangle(cornerRadius: 12))
                        }
                    }
                    .padding()
                }

                HStack(spacing: 8) {
                    Button {
                        if media.isListening {
                            media.stopDictation()
                        } else {
                            media.startDictation { transcript in
                                chatInput = transcript
                                Task { await sendMessage() }
                            }
                        }
                    } label: {
                        Image(systemName: media.isListening ? "mic.slash.fill" : "mic.fill")
                            .frame(width: 40, height: 40)
                    }
                    .buttonStyle(.borderedProminent)
                    .tint(media.isListening ? .red : .cyan)

                    TextField("Escribe a KAPAH...", text: $chatInput)
                        .textFieldStyle(.roundedBorder)

                    Button {
                        Task { await sendMessage() }
                    } label: {
                        Image(systemName: "paperplane.fill")
                            .frame(width: 40, height: 40)
                    }
                    .buttonStyle(.borderedProminent)
                    .disabled(sendingChat || chatInput.trimmingCharacters(in: .whitespaces).isEmpty)
                }
                .padding()
            }
            .navigationTitle("KAPAH Brain")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Toggle(isOn: $ttsEnabled) {
                        Image(systemName: ttsEnabled ? "speaker.wave.2" : "speaker.slash")
                    }
                }
            }
        }
    }

    private var hardwareTab: some View {
        NavigationStack {
            List {
                Section("Estado real de hardware iOS") {
                    Text(media.hardwareSummary)
                    Label(media.micAuthorized ? "Micrófono autorizado" : "Micrófono sin permiso", systemImage: "mic")
                        .foregroundStyle(media.micAuthorized ? .green : .orange)
                    Label(media.speechAuthorized ? "Voz española autorizada" : "Voz española sin permiso", systemImage: "waveform")
                        .foregroundStyle(media.speechAuthorized ? .green : .orange)
                    Label(media.cameraAuthorized ? "Cámara autorizada" : "Cámara sin permiso", systemImage: "camera")
                        .foregroundStyle(media.cameraAuthorized ? .green : .orange)
                }

                Section("Controles explícitos de privacidad") {
                    Button("Autorizar Micrófono y Voz") {
                        Task { await media.requestMicrophoneAndSpeech() }
                    }
                    Button("Autorizar Cámara") {
                        Task { await media.requestCamera() }
                    }
                    Button(media.cameraTestActive ? "Detener cámara activa" : "Probar hardware de cámara") {
                        media.toggleCameraTest()
                    }
                }

                if let err = media.mediaError {
                    Section("Aviso") {
                        Text(err).foregroundStyle(.red)
                    }
                }
            }
            .navigationTitle("Privacidad y Hardware")
        }
    }

    private var settingsTab: some View {
        NavigationStack {
            Form {
                Section("Conexión KAPAH Core (MacBook)") {
                    TextField("URL Backend", text: $backendUrl)
                        .keyboardType(.URL)
                        .textInputAutocapitalization(.never)
                        .autocorrectionDisabled()
                }

                Section("IA en servidor (sin claves en el iPhone)") {
                    Picker("Proveedor", selection: $aiProvider) {
                        Text("Google Gemini").tag("gemini")
                        Text("Groq Free").tag("groq")
                        Text("OpenRouter Free").tag("openrouter")
                    }
                    TextField("Modelo", text: $aiModel)
                        .textInputAutocapitalization(.never)
                    Toggle("Recordar preferencias entre sesiones", isOn: $rememberPrefs)

                    Button("Guardar en servidor KAPAH") {
                        Task {
                            try? await IOSBackendClient.updatePreferences(
                                baseUrl: backendUrl,
                                aiProvider: aiProvider,
                                aiModel: aiModel,
                                rememberPreferences: rememberPrefs
                            )
                            await refreshSync()
                        }
                    }
                }

                Section("Seguridad") {
                    Text("Las claves API nunca se guardan en el iPhone ni en el proyecto iOS; permanecen únicamente en el archivo .env de tu servidor.")
                        .font(.footnote)
                        .foregroundStyle(.secondary)
                }
            }
            .navigationTitle("Configuración")
        }
    }

    private func refreshSync() async {
        do {
            sync = try await IOSBackendClient.fetchSync(baseUrl: backendUrl)
            syncError = nil
        } catch {
            syncError = "Desconectado de \(backendUrl): \(error.localizedDescription)"
        }
    }

    private func sendMessage() async {
        let prompt = chatInput.trimmingCharacters(in: .whitespacesAndNewlines)
        guard !prompt.isEmpty, !sendingChat else { return }
        sendingChat = true
        aiError = nil
        chatInput = ""
        chatMessages.append(IOSChatMessage(role: "user", text: prompt, provider: nil))
        do {
            let res = try await IOSBackendClient.sendChat(baseUrl: backendUrl, message: prompt)
            chatMessages.append(IOSChatMessage(role: "assistant", text: res.reply, provider: res.providerUsed))
            if ttsEnabled {
                media.speakSpanish(res.reply)
            }
        } catch {
            aiError = "Error real de IA: \(error.localizedDescription)"
        }
        sendingChat = false
    }
}
