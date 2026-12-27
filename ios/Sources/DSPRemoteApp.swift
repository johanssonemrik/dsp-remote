import SwiftUI

@main
struct DSPRemoteApp: App {
    var body: some Scene {
        WindowGroup {
            WebScreen()
                .ignoresSafeArea()
                .background(Color(red: 20 / 255, green: 38 / 255, blue: 44 / 255).ignoresSafeArea())
                .preferredColorScheme(.dark)
        }
    }
}
