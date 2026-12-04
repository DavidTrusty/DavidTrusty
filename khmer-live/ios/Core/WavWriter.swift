// UNCOMPILED BY XCODE — written on Linux (4 Dec 2026) without a Mac, Xcode or an iPhone.
// Keep this header until a real Xcode build has happened. See ios/README.md.
//
// Core/WavWriter.swift — targets: KhmerLive app, KhmerLiveCoreTests. Foundation only.
// Port of wav() in app/src/engine/phpProviders.ts: 44-byte RIFF header + PCM16LE mono.
// api/transcribe.php requires: starts with "RIFF", 1 000 bytes … 1 MB, and it computes the length
// as (bytes − 44) / 32000, i.e. exactly 16 kHz mono 16-bit.

import Foundation

enum WavWriter {
    static func wav(pcm16le: Data, sampleRate: UInt32 = 16_000) -> Data {
        var d = Data(capacity: 44 + pcm16le.count)
        func u32(_ v: UInt32) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        func u16(_ v: UInt16) { withUnsafeBytes(of: v.littleEndian) { d.append(contentsOf: $0) } }
        d.append(contentsOf: Array("RIFF".utf8)); u32(36 + UInt32(pcm16le.count))
        d.append(contentsOf: Array("WAVE".utf8)); d.append(contentsOf: Array("fmt ".utf8))
        u32(16); u16(1); u16(1)                    // PCM, mono
        u32(sampleRate); u32(sampleRate * 2)       // byte rate
        u16(2); u16(16)                            // block align, bits
        d.append(contentsOf: Array("data".utf8)); u32(UInt32(pcm16le.count))
        d.append(pcm16le)
        return d
    }
}
