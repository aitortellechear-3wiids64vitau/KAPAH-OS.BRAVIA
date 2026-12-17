import AVFoundation
import Foundation
import Speech

@MainActor
public final class MediaPermissionsManager: ObservableObject {
    @Published public var micAuthorized = false
    @Published public var cameraAuthorized = false
    @Published public var speechAuthorized = false
    @Published public var isListening = false
    @Published public var isSpeaking = false
    @Published public var cameraTestActive = false
    @Published public var hardwareSummary = "Pulsa comprobar permisos para inspeccionar micrófono y cámara."
    @Published public var liveTranscript = ""
    @Published public var mediaError: String?

    private let audioEngine = AVAudioEngine()
    private let synthesizer = AVSpeechSynthesizer()
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private let speechRecognizer = SFSpeechRecognizer(locale: Locale(identifier: "es-ES"))
    private var captureSession: AVCaptureSession?

    public init() {
        refreshStatus()
    }

    public func refreshStatus() {
        micAuthorized = AVCaptureDevice.authorizationStatus(for: .audio) == .authorized
        cameraAuthorized = AVCaptureDevice.authorizationStatus(for: .video) == .authorized
        speechAuthorized = SFSpeechRecognizer.authorizationStatus() == .authorized
        let cams = AVCaptureDevice.DiscoverySession(
            deviceTypes: [.builtInWideAngleCamera, .externalUnknown],
            mediaType: .video,
            position: .unspecified
        ).devices
        let mics = AVCaptureDevice.DiscoverySession(
            deviceTypes: [.builtInMicrophone, .externalUnknown],
            mediaType: .audio,
            position: .unspecified
        ).devices
        hardwareSummary = "Cámaras macOS detectadas: \(cams.count) · Micrófonos detectados: \(mics.count)"
    }

    public func requestMicrophoneAndSpeech() async {
        let micGranted = await AVCaptureDevice.requestAccess(for: .audio)
        let speechStatus: SFSpeechRecognizerAuthorizationStatus = await withCheckedContinuation { cont in
            SFSpeechRecognizer.requestAuthorization { status in
                cont.resume(returning: status)
            }
        }
        micAuthorized = micGranted
        speechAuthorized = (speechStatus == .authorized)
        refreshStatus()
    }

    public func requestCamera() async {
        let granted = await AVCaptureDevice.requestAccess(for: .video)
        cameraAuthorized = granted
        refreshStatus()
    }

    public func startDictation(onResult: @escaping (String) -> Void) {
        mediaError = nil
        guard micAuthorized && speechAuthorized else {
            mediaError = "Autoriza micrófono y reconocimiento de voz en la pestaña Hardware antes de dictar."
            return
        }
        guard let recognizer = speechRecognizer, recognizer.isAvailable else {
            mediaError = "El reconocedor de voz español de macOS no está disponible en este momento."
            return
        }

        stopDictation()
        do {
            let req = SFSpeechAudioBufferRecognitionRequest()
            req.shouldReportPartialResults = true
            recognitionRequest = req

            let inputNode = audioEngine.inputNode
            let format = inputNode.outputFormat(forBus: 0)
            inputNode.installTap(onBus: 0, bufferSize: 1024, format: format) { buffer, _ in
                req.append(buffer)
            }
            audioEngine.prepare()
            try audioEngine.start()
            isListening = true

            recognitionTask = recognizer.recognitionTask(with: req) { [weak self] result, error in
                Task { @MainActor [weak self] in
                    guard let self else { return }
                    if let result {
                        self.liveTranscript = result.bestTranscription.formattedString
                        if result.isFinal {
                            let finalText = result.bestTranscription.formattedString
                            self.stopDictation()
                            onResult(finalText)
                        }
                    }
                    if let error {
                        self.mediaError = error.localizedDescription
                        self.stopDictation()
                    }
                }
            }
        } catch {
            mediaError = "No se pudo iniciar la captura de audio: \(error.localizedDescription)"
            stopDictation()
        }
    }

    public func stopDictation() {
        if audioEngine.isRunning {
            audioEngine.stop()
            audioEngine.inputNode.removeTap(onBus: 0)
        }
        recognitionRequest?.endAudio()
        recognitionTask?.cancel()
        recognitionRequest = nil
        recognitionTask = nil
        isListening = false
    }

    public func toggleCameraHardwareCheck() {
        if cameraTestActive {
            captureSession?.stopRunning()
            captureSession = nil
            cameraTestActive = false
            return
        }
        guard cameraAuthorized else {
            mediaError = "Permiso de cámara no concedido."
            return
        }
        let session = AVCaptureSession()
        guard let device = AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: device),
              session.canAddInput(input) else {
            mediaError = "No hay cámara física disponible para abrir."
            return
        }
        session.addInput(input)
        session.startRunning()
        captureSession = session
        cameraTestActive = true
    }

    public func speakSpanish(_ text: String) {
        guard !text.isEmpty else { return }
        if synthesizer.isSpeaking {
            synthesizer.stopSpeaking(at: .immediate)
        }
        let utterance = AVSpeechUtterance(string: text)
        utterance.voice = AVSpeechSynthesisVoice(language: "es-ES")
        utterance.rate = 0.5
        isSpeaking = true
        synthesizer.speak(utterance)
        Task {
            try? await Task.sleep(nanoseconds: 4_000_000_000)
            isSpeaking = false
        }
    }
}
