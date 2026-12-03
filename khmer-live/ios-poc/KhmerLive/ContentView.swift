// UNCOMPILED PROOF OF CONCEPT — written on Linux without Xcode, a Mac or an iPhone.
// Never compiled, never run. Expect compiler errors. See ios-poc/README.md.
//
// KhmerLive/ContentView.swift — target: KhmerLive (app) only.
//
// One screen: (first time) access code → big Start button → Khmer subtitles.
// Khmer labels are the ones the owner specified for the PWA (app/src/i18n.ts). The few new Khmer
// sentences in this proof of concept were written without a native speaker's review.

import SwiftUI

struct ContentView: View {
    @EnvironmentObject var model: AppModel
    @Environment(\.scenePhase) private var scenePhase
    @State private var code = ""
    @State private var showDetails = false

    var body: some View {
        VStack(spacing: 16) {
            if model.serverSimulated {
                // Project rule 2: simulated must look simulated. (This app also refuses to start then.)
                Text("សាកល្បង · SIMULATED — មិនមែនជាការបកប្រែពិតទេ")
                    .font(.headline).frame(maxWidth: .infinity).padding(8)
                    .background(Color.orange).foregroundColor(.black)
            }
            if !model.loggedIn { login } else { main }
        }
        .padding()
        .onAppear { model.armBroadcastRoute() }
        .onChange(of: scenePhase) { _, phase in
            if phase == .active { model.armBroadcastRoute() }
            if phase == .background { model.disarmIfIdle() }
        }
    }

    // ---- access code, typed once ---------------------------------------------------------------------
    private var login: some View {
        VStack(spacing: 16) {
            Text("Khmer Live").font(.largeTitle.bold())
            Text("បញ្ចូលលេខកូដ · Access code").font(.title3)
            TextField("000000", text: $code)
                .keyboardType(.numbersAndPunctuation).textContentType(.oneTimeCode)
                .multilineTextAlignment(.center).font(.title)
                .padding().overlay(RoundedRectangle(cornerRadius: 12).stroke(.secondary))
                .accessibilityIdentifier("access-code")
            Button { Task { await model.login(code: code) } } label: {
                Text("បន្ត · Continue").font(.title2.bold()).frame(maxWidth: .infinity, minHeight: 64)
            }
            .buttonStyle(.borderedProminent).disabled(code.count < 6)
            .accessibilityIdentifier("login")
            if let e = model.loginError { Text("⚠ \(e)").foregroundColor(.red) }
            Spacer()
        }
    }

    // ---- main ----------------------------------------------------------------------------------------
    private var main: some View {
        VStack(spacing: 14) {
            if model.running { runningHeader } else { startButton }
            notices
            subtitles
            Button(showDetails ? "▲" : "▼ ការកំណត់ · Details") { showDetails.toggle() }.font(.footnote)
            if showDetails {
                VStack(alignment: .leading, spacing: 6) {
                    Text("route: \(model.route == .direct ? "ScreenCaptureKit (iOS 27.2+)" : "ReplayKit broadcast")")
                    Text("voice: \(model.voice.rawValue) · spending: \(KLConfig.spend)")
                    Text(model.diagnostics)
                    if let r = model.lastStopReason { Text("last stop: \(r)") }
                    Button("Sign out") { model.logout() }
                }.font(.footnote.monospaced()).frame(maxWidth: .infinity, alignment: .leading)
            }
        }
    }

    private var startLabel: some View {
        Text("ចាប់ផ្តើមបកប្រែ").font(.title.bold()).foregroundColor(.white)
            .frame(maxWidth: .infinity, minHeight: 88)
            .background(RoundedRectangle(cornerRadius: 20).fill(Color.green))
    }

    @ViewBuilder private var startButton: some View {
        if model.route == .direct {
            Button { model.startDirect() } label: { startLabel }.accessibilityIdentifier("start")
        } else {
            // Our label underneath, Apple's broadcast button on top receiving the tap.
            ZStack { startLabel; BroadcastPicker().frame(maxWidth: .infinity, minHeight: 88) }
        }
        Text(model.route == .direct
             ? "បន្ទាប់មក ជ្រើស \"Entire Screen\" ហើយបើក YouTube · Then choose the whole screen and open your video app."
             : "បន្ទាប់មក ចុច \"Start Broadcast\" ហើយបើក YouTube · Then tap “Start Broadcast” and open your video app.")
            .font(.footnote).multilineTextAlignment(.center).foregroundColor(.secondary)
    }

    private var runningHeader: some View {
        VStack(spacing: 10) {
            Text(model.state == "translating" ? "កំពុងបកប្រែ" : "កំពុងស្តាប់").font(.title2.bold())
            Button { model.stop() } label: {
                Text("បញ្ឈប់ការបកប្រែ").font(.title2.bold()).foregroundColor(.white)
                    .frame(maxWidth: .infinity, minHeight: 64)
                    .background(RoundedRectangle(cornerRadius: 20).fill(Color.red))
            }.accessibilityIdentifier("stop")
        }
    }

    @ViewBuilder private var notices: some View {
        switch model.state {
        case "free_exhausted", "limit_reached":
            notice("ចំនួនប្រើឥតគិតថ្លៃអស់ហើយ។ កម្មវិធីមិនប្តូរទៅសេវាបង់ប្រាក់ដោយខ្លួនឯងទេ។" + reset(model.resetAt))
        case "no_sound":
            notice("មិនឮសំឡេងពីកម្មវិធីនេះទេ · No sound is arriving from the app in front (nothing playing, or it does not allow capture).")
        case "unauthorized":
            notice("លេខកូដលែងប្រើបានហើយ · The access code is no longer valid.")
        case "server_not_ready":
            notice("ម៉ាស៊ីនមេមិនទាន់រៀបចំរួចទេ · The server has no real providers configured (or not the free recogniser).")
        case "idle", "listening", "translating", "paused": EmptyView()
        default: notice("⚠ \(model.state)")
        }
        if model.running, model.voice == .none {
            notice("មានតែអក្សរ គ្មានសំឡេង · Subtitles only — no Khmer voice available." + reset(model.voiceResetAt))
        }
    }

    private func notice(_ s: String) -> some View {
        Text(s).font(.body).padding(10).frame(maxWidth: .infinity, alignment: .leading)
            .background(RoundedRectangle(cornerRadius: 12).fill(Color.yellow.opacity(0.25)))
    }

    private func reset(_ at: Int) -> String {
        guard at > 0 else { return "" }
        let f = DateFormatter(); f.dateStyle = .medium; f.timeStyle = .short
        return "\n↻ " + f.string(from: Date(timeIntervalSince1970: TimeInterval(at)))
    }

    private var subtitles: some View {
        ScrollViewReader { proxy in
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 12) {
                    ForEach(model.lines) { l in
                        VStack(alignment: .leading, spacing: 2) {
                            if l.failed {
                                // Never drop silently: show what was heard and why there is no Khmer.
                                Text("⚠ " + (l.source.isEmpty ? "(\(l.note ?? "?"))" : l.source)).font(.body).foregroundColor(.orange)
                            } else {
                                Text(l.khmer).font(.title2).lineSpacing(8)
                                if l.audioSkipped { Text("⏭ skip").font(.caption).foregroundColor(.secondary) }
                            }
                        }.id(l.id)
                    }
                    if !model.partial.isEmpty { Text(model.partial).font(.title2).lineSpacing(8).foregroundColor(.secondary).id(-1) }
                }
            }
            .onChange(of: model.lines.count) { _, _ in if let last = model.lines.last { proxy.scrollTo(last.id, anchor: .bottom) } }
        }
        .frame(maxHeight: .infinity)
    }
}
