import SwiftUI
import WebKit

/// Shows the screens in `www` and passes messages between them and Bluetooth.
struct WebScreen: UIViewRepresentable {
    func makeCoordinator() -> Bridge { Bridge() }

    func makeUIView(context: Context) -> WKWebView {
        let content = WKUserContentController()
        content.add(context.coordinator, name: "dsp")
        content.addUserScript(WKUserScript(
            source: "window.nativeStore = \(KeptValues.json());",
            injectionTime: .atDocumentStart,
            forMainFrameOnly: true
        ))

        let configuration = WKWebViewConfiguration()
        configuration.userContentController = content

        let web = WKWebView(frame: .zero, configuration: configuration)
        web.isOpaque = false
        web.backgroundColor = .clear
        web.scrollView.backgroundColor = .clear
        web.scrollView.bounces = false
        web.scrollView.contentInsetAdjustmentBehavior = .never
        web.allowsLinkPreview = false
        if #available(iOS 16.4, *) {
            web.isInspectable = true
        }

        context.coordinator.web = web
        if let folder = Bundle.main.url(forResource: "www", withExtension: nil) {
            web.loadFileURL(folder.appendingPathComponent("index.html"), allowingReadAccessTo: folder)
        }
        return web
    }

    func updateUIView(_ uiView: WKWebView, context: Context) {}
}

/// Small values the screens want to keep between launches.
enum KeptValues {
    private static let key = "dsp.store"

    static func set(_ name: String, _ value: String) {
        var all = UserDefaults.standard.dictionary(forKey: key) as? [String: String] ?? [:]
        all[name] = value
        UserDefaults.standard.set(all, forKey: key)
    }

    static func json() -> String {
        let all = UserDefaults.standard.dictionary(forKey: key) as? [String: String] ?? [:]
        guard let data = try? JSONSerialization.data(withJSONObject: all),
              let text = String(data: data, encoding: .utf8) else { return "{}" }
        return text
    }
}

final class Bridge: NSObject, WKScriptMessageHandler {
    weak var web: WKWebView?
    private var radio: DSPRadio?

    func userContentController(_ controller: WKUserContentController, didReceive message: WKScriptMessage) {
        guard let body = message.body as? [String: Any], let command = body["cmd"] as? String else { return }
        switch command {
        case "hello":
            // Creating the radio is what makes iOS ask for Bluetooth permission.
            if radio == nil {
                radio = DSPRadio { [weak self] event in self?.send(event) }
            } else {
                radio?.reportState()
            }
        case "scan":
            radio?.scan()
        case "stopScan":
            radio?.stopScan()
        case "connect":
            if let id = body["id"] as? String { radio?.connect(id) }
        case "disconnect":
            radio?.disconnect()
        case "write":
            if let hex = body["hex"] as? String { radio?.write(hex) }
        case "remember":
            if let key = body["key"] as? String, let value = body["value"] as? String { KeptValues.set(key, value) }
        default:
            break
        }
    }

    private func send(_ event: [String: Any]) {
        guard let data = try? JSONSerialization.data(withJSONObject: event),
              let json = String(data: data, encoding: .utf8) else { return }
        web?.evaluateJavaScript("window.nativeEvent(\(json));", completionHandler: nil)
    }
}
