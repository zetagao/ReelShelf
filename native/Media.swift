import AVFoundation
import AVKit
import AppKit
import Foundation
import NaturalLanguage
import Vision

func emit(_ object: Any) throws {
  FileHandle.standardOutput.write(try JSONSerialization.data(withJSONObject: object))
}
enum Failure: Error { case unreadable }
func pictures(
  _ asset: AVAsset, width: Int, fractions: [Double], visit: (CGImage, Double) throws -> Void
) throws {
  let seconds = asset.duration.seconds
  guard seconds.isFinite && seconds > 0 else { throw Failure.unreadable }
  let gen = AVAssetImageGenerator(asset: asset)
  gen.appliesPreferredTrackTransform = true
  gen.maximumSize = CGSize(width: width, height: width)
  let tolerance = CMTime(seconds: min(0.08, seconds / 80), preferredTimescale: 60000)
  gen.requestedTimeToleranceBefore = tolerance
  gen.requestedTimeToleranceAfter = tolerance
  for f in fractions {
    try autoreleasepool {
      let t = CMTime(seconds: max(0, min(seconds - 0.02, f * seconds)), preferredTimescale: 60000)
      var actual = CMTime.zero
      if let image = try? gen.copyCGImage(at: t, actualTime: &actual) {
        try visit(image, actual.seconds)
      }
    }
  }
}

func waveform(_ asset: AVAsset) throws -> [Int] {
  guard let audio = asset.tracks(withMediaType: .audio).first else { return [] }
  let length = asset.duration.seconds
  guard length.isFinite && length > 0 else { return [] }
  let reader = try AVAssetReader(asset: asset)
  let output = AVAssetReaderTrackOutput(
    track: audio,
    outputSettings: [
      AVFormatIDKey: kAudioFormatLinearPCM, AVLinearPCMBitDepthKey: 16,
      AVLinearPCMIsFloatKey: false, AVLinearPCMIsBigEndianKey: false,
      AVLinearPCMIsNonInterleaved: false,
    ])
  output.alwaysCopiesSampleData = false
  guard reader.canAdd(output) else { return [] }
  reader.add(output)
  guard reader.startReading() else { return [] }
  var bars = [Int](repeating: 0, count: 1200)
  while reader.status == .reading {
    let more = autoreleasepool { () -> Bool in
      guard let sample = output.copyNextSampleBuffer() else { return false }
      guard let buffer = CMSampleBufferGetDataBuffer(sample) else { return true }
      let t = CMSampleBufferGetPresentationTimeStamp(sample).seconds
      let span = CMSampleBufferGetDuration(sample).seconds
      let n = CMBlockBufferGetDataLength(buffer) / 2
      guard n > 0 && t.isFinite else { return true }
      var values = [Int16](repeating: 0, count: n)
      let ok = values.withUnsafeMutableBytes {
        CMBlockBufferCopyDataBytes(
          buffer, atOffset: 0, dataLength: n * 2, destination: $0.baseAddress!)
      }
      if ok == 0 {
        for i in stride(from: 0, to: n, by: max(1, n / 512)) {
          let dt = span.isFinite ? span * Double(i) / Double(n) : 0
          let b = min(1199, max(0, Int((t + dt) / length * 1200)))
          bars[b] = max(bars[b], abs(Int(values[i])))
        }
      }
      return true
    }
    if !more { break }
  }
  return bars.map { Int(sqrt(Double($0) / 32768.0) * 255) }
}

// Estimate the dominant garment color from the upper center of a detected body.
func color(_ image: CGImage, _ rect: CGRect) -> String {
  let region = CGRect(
    x: rect.minX + rect.width * 0.25, y: 1 - rect.maxY + rect.height * 0.24,
    width: rect.width * 0.5, height: rect.height * 0.25)
  let box = region.applying(.init(scaleX: CGFloat(image.width), y: CGFloat(image.height)))
  guard let part = image.cropping(to: box) else { return "" }
  var pixel = [UInt8](repeating: 0, count: 4)
  pixel.withUnsafeMutableBytes { ptr in
    let c = CGContext(
      data: ptr.baseAddress, width: 1, height: 1, bitsPerComponent: 8, bytesPerRow: 4,
      space: CGColorSpaceCreateDeviceRGB(), bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
    c?.interpolationQuality = .high
    c?.draw(part, in: CGRect(x: 0, y: 0, width: 1, height: 1))
  }
  let (r, g, b) = (Int(pixel[0]), Int(pixel[1]), Int(pixel[2]))
  if max(r, g, b) < 55 { return "黑衣" }
  if min(r, g, b) > 195 { return "白衣" }
  if max(r, g, b) - min(r, g, b) < 29 { return "灰衣" }
  if r > b && r > g { return g > r * 4 / 5 ? "黄衣" : "红衣" }
  return g > b ? "绿衣" : "蓝衣"
}

func analyze(_ asset: AVAsset) throws -> [String: Any] {
  var classes = [String: Float]()
  var words = Set<String>()
  var hints = Set<String>()
  var frames = 0
  try pictures(asset, width: 640, fractions: [0.10, 0.36, 0.63, 0.88]) { image, _ in
    let classify = VNClassifyImageRequest()
    let faces = VNDetectFaceRectanglesRequest()
    let people = VNDetectHumanRectanglesRequest()
    people.upperBodyOnly = true
    let text = VNRecognizeTextRequest()
    text.recognitionLanguages = ["zh-Hans", "en-US"]
    text.recognitionLevel = .accurate
    text.usesLanguageCorrection = false
    text.minimumTextHeight = 0.034
    let handler = VNImageRequestHandler(cgImage: image, options: [:])
    try handler.perform([classify, faces, people])
    frames += 1
    for obs in (classify.results ?? []).prefix(16) where obs.confidence > 0.08 {
      classes[obs.identifier] = max(classes[obs.identifier] ?? 0, obs.confidence)
    }
    let bodies = (people.results ?? []).filter { $0.confidence > 0.48 }
    let facesFound = faces.results ?? []
    let count = max(bodies.count, facesFound.count)
    if count > 0 { hints.insert("人物") }
    if count == 2 { hints.insert("双人") }
    if count > 2 { hints.insert("多人") }
    if facesFound.contains(where: { $0.boundingBox.height > 0.35 }) { hints.insert("面部特写") }
    if !bodies.isEmpty && facesFound.isEmpty { hints.insert("侧身或背影") }
    for person in bodies.prefix(4) { hints.insert(color(image, person.boundingBox)) }
    if frames % 2 == 1, (try? handler.perform([text])) != nil {
      for obs in (text.results ?? []).prefix(12) {
        if let s = obs.topCandidates(1).first, s.confidence > 0.48 {
          words.insert(String(s.string.prefix(64)))
        }
      }
    }
  }
  if frames == 0 { throw Failure.unreadable }
  return [
    "labels": classes.sorted { $0.value > $1.value }.prefix(22).map { $0.key },
    "hints": hints.sorted(), "text": String(words.sorted().joined(separator: " ").prefix(512)),
    "frames": frames,
  ]
}

final class PlayWindow: NSObject, NSWindowDelegate {
  func windowWillClose(_ notification: Notification) { NSApp.terminate(nil) }
  func play(_ asset: AVAsset, start: Double) {
    let app = NSApplication.shared
    app.setActivationPolicy(.regular)
    let window = NSWindow(
      contentRect: NSRect(x: 0, y: 0, width: 980, height: 560),
      styleMask: [.titled, .closable, .miniaturizable, .resizable], backing: .buffered, defer: false
    )
    window.isReleasedWhenClosed = false
    window.title = "ReelShelf · " + ((asset as? AVURLAsset)?.url.lastPathComponent ?? "")
    let view = AVPlayerView(frame: window.contentView!.bounds)
    let player = AVPlayer(playerItem: AVPlayerItem(asset: asset))
    view.player = player
    view.showsFullScreenToggleButton = true
    view.allowsPictureInPicturePlayback = true
    window.contentView = view
    window.delegate = self
    window.center()
    window.makeKeyAndOrderFront(nil)
    app.activate(ignoringOtherApps: true)
    if start > 0 { player.seek(to: CMTime(seconds: start, preferredTimescale: 600)) }
    if CommandLine.arguments.contains("--verify-playback") {
      player.isMuted = true
      DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
        let t = player.currentTime().seconds
        let ok = player.currentItem?.status == .readyToPlay && t.isFinite && t > 0.03
        try? emit(["played": ok, "seconds": t.isFinite ? t : 0])
        exit(ok ? 0 : 1)
      }
    }
    player.play()
    withExtendedLifetime((self, window)) { app.run() }
  }
}
func run() throws {
  let args = CommandLine.arguments
  guard args.count >= 3 else { throw Failure.unreadable }
  if args[1] == "semantic" {
    let strings = try JSONDecoder().decode(
      [String].self, from: FileHandle.standardInput.readDataToEndOfFile())
    let lang: NLLanguage =
      args[2].range(of: "[一-龥]", options: .regularExpression) == nil ? .english : .simplifiedChinese
    guard let model = NLEmbedding.sentenceEmbedding(for: lang) else {
      try emit([String: Double]())
      return
    }
    var results = [String: Double]()
    for s in strings {
      let score = 1 - model.distance(between: args[2], and: s)
      if score.isFinite { results[s] = score }
    }
    try emit(results)
    return
  }
  let asset = AVURLAsset(url: URL(fileURLWithPath: args[2]))
  switch args[1] {
  case "recognize": try emit(try analyze(asset))
  case "wave": try emit(try waveform(asset))
  case "play":
    guard asset.isPlayable else { throw Failure.unreadable }
    PlayWindow().play(asset, start: args.count > 3 ? Double(args[3]) ?? 0 : 0)
  case "frames":
    var data = [[String: Any]]()
    let fractions = args[3].split(separator: ",").compactMap { Double($0) }
    try pictures(asset, width: fractions.count == 1 ? 480 : 320, fractions: fractions) { image, t in
      if let jpeg = NSBitmapImageRep(cgImage: image).representation(
        using: .jpeg, properties: [.compressionFactor: 0.80])
      {
        data.append(["time": t, "src": "data:image/jpeg;base64," + jpeg.base64EncodedString()])
      }
    }
    if data.isEmpty { throw Failure.unreadable }
    try emit(data)
  default: throw Failure.unreadable
  }
}
do { try run() } catch {
  FileHandle.standardError.write(Data("\(error.localizedDescription)\n".utf8))
  exit(1)
}
