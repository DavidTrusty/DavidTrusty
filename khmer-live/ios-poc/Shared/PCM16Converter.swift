// UNCOMPILED PROOF OF CONCEPT — written on Linux without Xcode, a Mac or an iPhone.
// Never compiled, never run. Expect compiler errors. See ios-poc/README.md.
//
// Shared/PCM16Converter.swift — target membership: app AND extension.
//
// Turns whatever the system delivers (ReplayKit `.audioApp`, or ScreenCaptureKit `.audio`) into
// 16 kHz mono PCM16 little-endian, the format api/transcribe.php expects.
//
// What the system delivers is NOT documented for ReplayKit. Reports (unverified here): 44.1 kHz
// stereo 16-bit, sometimes big-endian; one 2018 forum post saw 22 kHz. ScreenCaptureKit is
// documented to deliver the sample rate / channel count asked for (8/16/24/48 kHz, 1 or 2 channels),
// and a 2026 forum post shows 48 kHz stereo Float32 de-interleaved by default. So: never assume,
// read the format from each buffer and rebuild the converter when it changes.

import AVFoundation
import CoreMedia

final class PCM16Converter {
    private var converter: AVAudioConverter?
    private var inFormat: AVAudioFormat?
    private let outFormat = AVAudioFormat(commonFormat: .pcmFormatInt16, sampleRate: 16_000, channels: 1, interleaved: true)!

    /// Human-readable description of the last input format, for the first-run test log.
    private(set) var lastInputDescription = "-"

    /// Returns 16 kHz mono PCM16LE bytes, or nil if the buffer could not be read.
    /// Allocates two small buffers per call (≈20–100 ms of audio) and keeps nothing.
    func convert(_ sample: CMSampleBuffer) -> Data? {
        guard CMSampleBufferDataIsReady(sample),
              let desc = CMSampleBufferGetFormatDescription(sample) else { return nil }
        let fmt = AVAudioFormat(cmAudioFormatDescription: desc)
        if inFormat == nil || !(inFormat!.isEqual(fmt)) {
            guard let c = AVAudioConverter(from: fmt, to: outFormat) else { return nil }
            c.downmix = true                       // stereo → mono by mixing, not by dropping a channel
            converter = c; inFormat = fmt
            lastInputDescription = "\(fmt)"
        }
        let frames = AVAudioFrameCount(CMSampleBufferGetNumSamples(sample))
        guard frames > 0, let converter,
              let inBuf = AVAudioPCMBuffer(pcmFormat: fmt, frameCapacity: frames) else { return nil }
        inBuf.frameLength = frames
        guard CMSampleBufferCopyPCMDataIntoAudioBufferList(sample, at: 0, frameCount: Int32(frames),
                                                           into: inBuf.mutableAudioBufferList) == noErr else { return nil }

        let capacity = AVAudioFrameCount(Double(frames) * 16_000 / fmt.sampleRate) + 256
        guard let outBuf = AVAudioPCMBuffer(pcmFormat: outFormat, frameCapacity: capacity) else { return nil }
        var fed = false
        var err: NSError?
        let status = converter.convert(to: outBuf, error: &err) { _, outStatus in
            if fed { outStatus.pointee = .noDataNow; return nil }
            fed = true
            outStatus.pointee = .haveData
            return inBuf
        }
        guard status != .error, err == nil, outBuf.frameLength > 0, let ch = outBuf.int16ChannelData else { return nil }
        return Data(bytes: ch[0], count: Int(outBuf.frameLength) * 2)   // arm64 is little-endian
    }

    func reset() { converter = nil; inFormat = nil }
}
