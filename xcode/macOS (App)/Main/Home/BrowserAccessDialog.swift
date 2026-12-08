//
//  BrowserAccessDialog.swift
//  Ghostery
//
//  Dialog with the steps to let the app read the data of a browser, so it
//  can check if Ghostery is enabled in it, opened from the card of the
//  browser. Its button opens the panel in which the user gives the app
//  access to the folder of the browser, as the sandbox of the app requires.
//

import SwiftUI

fileprivate enum Constants {
  static let width: CGFloat = 560
  static let topPadding: CGFloat = 64
  static let bottomPadding: CGFloat = 40
  static let textSpacing: CGFloat = 8
  // Of the texts, so they wrap as in the design
  static let textWidth: CGFloat = 427
  // Between the texts and the buttons
  static let buttonsSpacing: CGFloat = 32
  static let buttonSpacing: CGFloat = 8
  static let buttonLabelPadding: CGFloat = 8
}

fileprivate enum Strings {
  // You can translate your strings here
  static let cancel = String(localized: "Cancel", comment: "Button closing the dialog")
  static let `continue` = String(localized: "Continue", comment: "Button of the dialog, which opens the window in which the user gives the app access to the folder of the browser")
  static let allowAccess = String(localized: "Allow access", comment: "Button of the window in which the user gives the app access to the folder of a browser")

  static func steps(for browser: ExternalBrowser) -> LocalizedStringResource {
    LocalizedStringResource(
      "To check if Ghostery is enabled in \(browser.name), allow access to the browser’s folder. Click **Continue**, and then **Allow access** in the window that opens.",
      comment: "Shown when the app can't read the data of a browser. The placeholder is the name of the browser. The parts between ** are the names of the buttons, in bold."
    )
  }

  static func panelMessage(for browser: ExternalBrowser) -> String {
    String(
      localized: "To check if Ghostery is enabled in \(browser.name), allow access to this folder. Ghostery only checks its own extension, and nothing leaves your Mac.",
      comment: "Shown above the folder of a browser, in the window in which the user gives the app access to it. The placeholder is the name of the browser."
    )
  }
}

struct BrowserAccessDialog: View {
  /// Also of the button of the card opening it
  static let title = String(localized: "Permissions required", comment: "Button of the card of a browser whose data the app can't read, so it can't tell if Ghostery is enabled in it, and title of the dialog the button opens")

  let browser: ExternalBrowser
  var onClose: () -> Void

  var body: some View {
    AppDialog(width: Constants.width, onClose: onClose) {
      VStack(spacing: 0) {
        VStack(spacing: Constants.textSpacing) {
          Text(Self.title)
            .textStyle(.headlineS)
            .accessibilityAddTraits(.isHeader)
          Text(Strings.steps(for: browser), boldFont: AppTextStyle.labelM.font)
            .textStyle(.bodyM)
        }
        .foregroundColor(Colors.foregroundPrimary)
        .multilineTextAlignment(.center)
        .fixedSize(horizontal: false, vertical: true)
        .frame(maxWidth: Constants.textWidth)
        .padding(.bottom, Constants.buttonsSpacing)

        HStack(spacing: Constants.buttonSpacing) {
          Button(action: onClose) {
            Text(Strings.cancel)
              .padding(.horizontal, Constants.buttonLabelPadding)
          }
          .buttonStyle(AppButtonStyle(kind: .secondaryGray, size: .large))

          Button {
            // The panel shows over the card, which changes once the user
            // gives the access
            onClose()
            Task { await BrowserAccessPanel.show(for: browser) }
          } label: {
            Text(Strings.continue)
              .padding(.horizontal, Constants.buttonLabelPadding)
          }
          .buttonStyle(AppButtonStyle(kind: .primary, size: .large))
        }
        // The buttons fit their titles
        .fixedSize()
      }
      .frame(maxWidth: .infinity)
      .padding(.top, Constants.topPadding)
      .padding(.bottom, Constants.bottomPadding)
    }
  }
}

/// Open panel in the folder of the profiles of the browser, which gives the
/// app access to it when the user allows it
private enum BrowserAccessPanel {
  /// Shows the panel over the window, and keeps the access the user gives
  @MainActor
  static func show(for browser: ExternalBrowser) async {
    let panel = NSOpenPanel()
    let delegate = BrowserAccessPanelDelegate(browser: browser)
    panel.delegate = delegate
    panel.directoryURL = browser.profilesURL
    panel.canChooseFiles = false
    panel.canChooseDirectories = true
    panel.allowsMultipleSelection = false
    panel.canCreateDirectories = false
    panel.message = Strings.panelMessage(for: browser)
    panel.prompt = Strings.allowAccess

    let response: NSApplication.ModalResponse
    if let window = NSApp.keyWindow {
      response = await panel.beginSheetModal(for: window)
    } else {
      response = await panel.begin()
    }
    // The panel keeps only a weak reference to its delegate
    withExtendedLifetime(delegate) {}

    guard response == .OK, let url = panel.url else { return }
    await ExternalBrowserStates.shared.keepAccess(to: url)
  }
}

/// Lets the user select only the folder of the profiles, in which the panel
/// opens, or a folder containing it, and not the folders in it
private final class BrowserAccessPanelDelegate: NSObject, NSOpenSavePanelDelegate {
  let browser: ExternalBrowser

  init(browser: ExternalBrowser) {
    self.browser = browser
  }

  func panel(_ sender: Any, shouldEnable url: URL) -> Bool {
    browser.hasProfiles(in: url)
  }
}

#Preview {
  BrowserAccessDialog(browser: .firefox, onClose: {})
    .padding(40)
}
