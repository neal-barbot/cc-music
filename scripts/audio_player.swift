import Foundation
import AVFoundation

struct Command: Decodable {
    let id: Int
    let method: String
    let params: [String: JSONValue]?
}

enum JSONValue: Decodable {
    case string(String)
    case number(Double)
    case bool(Bool)
    case null

    init(from decoder: Decoder) throws {
        let container = try decoder.singleValueContainer()
        if container.decodeNil() {
            self = .null
        } else if let v = try? container.decode(Bool.self) {
            self = .bool(v)
        } else if let v = try? container.decode(Double.self) {
            self = .number(v)
        } else if let v = try? container.decode(String.self) {
            self = .string(v)
        } else {
            self = .null
        }
    }

    var asString: String? {
        if case .string(let v) = self { return v }
        return nil
    }

    var asDouble: Double? {
        if case .number(let v) = self { return v }
        return nil
    }
}

final class PlayerHost {
    private var player: AVAudioPlayer?
    private var rateTimer: Timer?
    private var volumeTimer: Timer?
    private var targetRate: Float = 1.0
    private var targetVolume: Float = 1.0
    private var loadedPath: String?
    private var paused = false
    private var stopFadePending = false

    func process(line: String) {
        guard let data = line.data(using: .utf8) else { return }
        do {
            let cmd = try JSONDecoder().decode(Command.self, from: data)
            switch cmd.method {
            case "load":
                try load(path: cmd.params?["path"]?.asString)
                reply(id: cmd.id, result: state())
            case "playLoop":
                let fadeInMs = cmd.params?["fadeInMs"]?.asDouble ?? 0
                try playLoop(fadeInMs: fadeInMs)
                reply(id: cmd.id, result: state())
            case "pause":
                pause()
                reply(id: cmd.id, result: state())
            case "stop":
                let fadeOutMs = cmd.params?["fadeOutMs"]?.asDouble ?? 0
                stop(fadeOutMs: fadeOutMs)
                reply(id: cmd.id, result: state())
            case "setRate":
                let rate = cmd.params?["rate"]?.asDouble ?? 1.0
                let transitionMs = cmd.params?["transitionMs"]?.asDouble ?? 0
                setRate(rate: Float(rate), transitionMs: transitionMs)
                reply(id: cmd.id, result: state())
            case "setVolume":
                let volume = cmd.params?["volume"]?.asDouble ?? 1.0
                let transitionMs = cmd.params?["transitionMs"]?.asDouble ?? 0
                setVolume(volume: Float(volume), transitionMs: transitionMs)
                reply(id: cmd.id, result: state())
            case "state":
                reply(id: cmd.id, result: state())
            default:
                error(id: cmd.id, message: "Unknown method: \(cmd.method)")
            }
        } catch {
            genericError(message: "Invalid command: \(error.localizedDescription)")
        }
    }

    private func load(path: String?) throws {
        guard let path, !path.isEmpty else {
            throw NSError(domain: "Player", code: 1, userInfo: [NSLocalizedDescriptionKey: "path is required"])
        }
        let url = URL(fileURLWithPath: path)
        guard FileManager.default.fileExists(atPath: url.path) else {
            throw NSError(domain: "Player", code: 2, userInfo: [NSLocalizedDescriptionKey: "track file not found: \(path)"])
        }
        let p = try AVAudioPlayer(contentsOf: url)
        p.enableRate = true
        p.rate = targetRate
        p.volume = targetVolume
        p.numberOfLoops = -1
        p.prepareToPlay()
        player = p
        loadedPath = path
        paused = false
    }

    private func playLoop(fadeInMs: Double) throws {
        guard let p = player else {
            throw NSError(domain: "Player", code: 3, userInfo: [NSLocalizedDescriptionKey: "no track loaded"])
        }
        stopFadePending = false
        volumeTimer?.invalidate()
        p.numberOfLoops = -1
        if !p.isPlaying && fadeInMs > 0 {
            p.volume = 0
        }
        p.play()
        paused = false
        fadeVolume(to: targetVolume, durationMs: fadeInMs)
    }

    private func pause() {
        stopFadePending = false
        volumeTimer?.invalidate()
        player?.pause()
        paused = true
    }

    private func stop(fadeOutMs: Double) {
        guard let p = player else { return }
        volumeTimer?.invalidate()
        if fadeOutMs <= 0 || !p.isPlaying {
            p.stop()
            p.currentTime = 0
            p.volume = targetVolume
            paused = false
            stopFadePending = false
            return
        }

        stopFadePending = true
        fadeVolume(to: 0, durationMs: fadeOutMs) { [weak self, weak p] in
            if let p {
                p.stop()
                p.currentTime = 0
                p.volume = self?.targetVolume ?? 1.0
            }
            self?.stopFadePending = false
        }
        paused = false
    }

    private func setRate(rate: Float, transitionMs: Double) {
        let clamped = min(max(rate, 0.5), 2.0)
        targetRate = clamped
        guard let p = player else { return }

        rateTimer?.invalidate()
        if transitionMs <= 0 {
            p.rate = clamped
            return
        }

        let startRate = p.rate
        let durationSec = transitionMs / 1000.0
        let interval = 0.05
        let steps = max(1, Int(durationSec / interval))
        var step = 0

        rateTimer = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { [weak self] timer in
            step += 1
            let t = min(1.0, Double(step) / Double(steps))
            let current = startRate + (clamped - startRate) * Float(t)
            p.rate = current
            if step >= steps {
                p.rate = clamped
                timer.invalidate()
                self?.rateTimer = nil
            }
        }
    }

    private func setVolume(volume: Float, transitionMs: Double) {
        let clamped = min(max(volume, 0), 1)
        targetVolume = clamped
        if stopFadePending {
            return
        }
        fadeVolume(to: clamped, durationMs: transitionMs)
    }

    private func fadeVolume(to volume: Float, durationMs: Double, completion: (() -> Void)? = nil) {
        guard let p = player else {
            completion?()
            return
        }

        let clamped = min(max(volume, 0), 1)
        volumeTimer?.invalidate()
        if durationMs <= 0 {
            p.volume = clamped
            completion?()
            return
        }

        let startVolume = p.volume
        let durationSec = durationMs / 1000.0
        let interval = 0.04
        let steps = max(1, Int(durationSec / interval))
        var step = 0

        volumeTimer = Timer.scheduledTimer(withTimeInterval: interval, repeats: true) { [weak self] timer in
            step += 1
            let t = min(1.0, Double(step) / Double(steps))
            p.volume = startVolume + (clamped - startVolume) * Float(t)
            if step >= steps {
                p.volume = clamped
                timer.invalidate()
                self?.volumeTimer = nil
                completion?()
            }
        }
    }

    private func state() -> [String: Any] {
        return [
            "loaded": player != nil,
            "path": loadedPath as Any,
            "playing": player?.isPlaying ?? false,
            "paused": paused,
            "rate": player?.rate ?? targetRate,
            "volume": player?.volume ?? targetVolume
        ]
    }

    private func reply(id: Int, result: [String: Any]) {
        write([
            "id": id,
            "ok": true,
            "result": result
        ])
    }

    private func error(id: Int, message: String) {
        write([
            "id": id,
            "ok": false,
            "error": message
        ])
    }

    private func genericError(message: String) {
        write([
            "ok": false,
            "error": message
        ])
    }

    private func write(_ payload: [String: Any]) {
        guard JSONSerialization.isValidJSONObject(payload),
              let data = try? JSONSerialization.data(withJSONObject: payload, options: []),
              let text = String(data: data, encoding: .utf8) else {
            return
        }
        FileHandle.standardOutput.write((text + "\n").data(using: .utf8)!)
    }
}

let host = PlayerHost()

DispatchQueue.global(qos: .userInitiated).async {
    while let line = readLine() {
        DispatchQueue.main.async {
            host.process(line: line)
        }
    }
    exit(0)
}

RunLoop.main.run()
