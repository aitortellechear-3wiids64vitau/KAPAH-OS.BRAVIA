import AVFoundation
import Foundation
import Speech

@MainActor
public final class IOSMediaManager: ObservableObject {
    @Published public var micAuthorized = false
    @Published public var cameraAuthorized = false
    @Published public var speechAuthorized = false
    @Published public var isListening = false
    @Published public var isSpeaking = false
    @Published public var cameraTestActive = false
    @Published public var hardwareSummary = "Pulsa comprobar permisos para inspeccionar cámara y micrófono."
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

        let videoDiscovery = AVCaptureDevice.DiscoverySession(
            deviceTypes: [.builtInWideAngleCamera, .builtInUltraWideCamera, .builtInTelephotoCamera],
            mediaType: .video,
            position: .unspecified
        )
        let audioDiscovery = AVCaptureDevice.DiscoverySession(
            deviceTypes: [.microphone],
            mediaType: .audio,
            position: .unspecified
        )
        hardwareSummary = "Cámaras iPhone: \(videoDiscovery.devices.count) · Micrófonos iOS: \(audioDiscovery.devices.count)"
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
            mediaError = "Concede permisos de micrófono y voz en la pestaña Hardware antes de dictar."
            return
        }
        guard let recognizer = speechRecognizer, recognizer.isAvailable else {
            mediaError = "El reconocimiento de voz en español no está disponible ahora en iOS."
            return
        }

        stopDictation()
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.playAndRecord, mode: .measurement, options: [.defaultToSpeaker, .duckOthers])
            try session.setActive(true, options: .notifyOthersOnDeactivation)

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
            mediaError = "Error iniciando micrófono iOS: \(error.localizedDescription)"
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

    public func toggleCameraTest() {
        if cameraTestActive {
            captureSession?.stopRunning()
            captureSession = nil
            cameraTestActive = false
            return
        }
        guard cameraAuthorized else {
            mediaError = "Permiso de cámara denegado."
            return
        }
        let session = AVCaptureSession()
        guard let device = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .front)
                ?? AVCaptureDevice.default(for: .video),
              let input = try? AVCaptureDeviceInput(device: device),
              session.canAddInput(input) else {
            mediaError = "No se encontró cámara compatible en este dispositivo."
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
        try? AVAudioSession.sharedInstance().setCategory(.playback, mode: .default)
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
