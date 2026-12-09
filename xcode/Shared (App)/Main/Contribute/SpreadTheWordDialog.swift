//
//  SpreadTheWordDialog.swift
//  Ghostery
//
//  Dialog for sharing Ghostery, opened from the Contribute section.
//

import SwiftUI

fileprivate enum Constants {
  static let textSpacing: CGFloat = 8
  static let shareSpacing: CGFloat = 8

  static let buttonsSpacing: CGFloat = 4
  static let buttonIconSize: CGFloat = 24

  static let tooltipSpacing: CGFloat = 4
  static let tooltipHorizontalPadding: CGFloat = 8
  static let tooltipVerticalPadding: CGFloat = 4
  static let tooltipCornerRadius: CGFloat = 4
  static let tooltipBorderLineWidth: CGFloat = 0.5
  static let tooltipShadowRadius: CGFloat = 6
  static let tooltipShadowY: CGFloat = 4
  static let tooltipShadowColor = Color(red: 32 / 255, green: 44 / 255, blue: 68 / 255).opacity(0.2)
}

fileprivate enum Strings {
  // You can translate your strings here
  static let title = String(localized: "Help more people browse without ads and trackers", comment: "Title of the dialog with the ways to share Ghostery")
  static let description = String(localized: "Every share helps Ghostery reach new people and stay free and independent.", comment: "Below “Help more people browse without ads and trackers”")
  static let share = String(localized: "Share via", comment: "Shown above the buttons sharing Ghostery on Facebook, X, LinkedIn and in other ways")
  static let shareOnFacebook = String(localized: "Share on Facebook")
  static let shareOnX = String(localized: "Share on X", comment: "X is the social network formerly known as Twitter")
  static let shareOnLinkedin = String(localized: "Share on LinkedIn")
  static let copy = String(localized: "Copy to clipboard")
  #if os(macOS)
  static let shareByEmail = String(localized: "Share by email")
  #else
  static let shareMore = String(localized: "More ways to share", comment: "Button opening the share sheet of the system, with the message about Ghostery")
  #endif
  // For the post on X
  static let message = String(localized: "Browse the web safer, faster & with less ads.\nGet Ghostery for your browser.", comment: "Message shared with the link to Ghostery, in two lines")

  static let emailSubject = String(localized: "You should try Ghostery", comment: "Subject of the email sharing Ghostery")
  static let shareMessage = String(localized: "Block ads, trackers & cookie pop-ups in your browser.\nGet Ghostery for free.", comment: "Message sharing Ghostery by email, by copying it and, on iPhones and iPads, with other apps. In two lines, followed by the link.")
  // For the email, the clipboard and the other apps, with the link in its
  // own paragraph below the message
  static let messageWithLink = "\(shareMessage)\n\n\(URLs.ghostery.absoluteString)"
}

/// Sizes of the dialog, which differ between the Mac, iPhones and iPads
fileprivate struct SpreadTheWordLayout: PlatformLayout {
  var width: CGFloat
  var topPadding: CGFloat
  var bottomPadding: CGFloat
  var imageWidth: CGFloat
  var imageHeight: CGFloat
  var imageBottomPadding: CGFloat
  /// Of the texts, so they wrap as in the design
  var textWidth: CGFloat
  var titleStyle: AppTextStyle
  var descriptionStyle: AppTextStyle
  var shareTopPadding: CGFloat
  var buttonSize: CGFloat

  #if os(macOS)
  static let mac = SpreadTheWordLayout(
    width: 560,
    topPadding: 40,
    bottomPadding: 54,
    imageWidth: 400,
    imageHeight: 240,
    imageBottomPadding: 39,
    textWidth: 325,
    titleStyle: .headlineS,
    descriptionStyle: .bodyM,
    shareTopPadding: 16,
    buttonSize: 40
  )
  #else
  static let phone = SpreadTheWordLayout(
    width: 540,
    topPadding: 24,
    bottomPadding: 40,
    imageWidth: 320,
    imageHeight: 192,
    imageBottomPadding: 32,
    textWidth: 327,
    titleStyle: .headlineS,
    descriptionStyle: .bodyM,
    shareTopPadding: 32,
    buttonSize: 48
  )
  static let tablet = SpreadTheWordLayout(
    width: 540,
    topPadding: 40,
    bottomPadding: 64,
    imageWidth: 400,
    imageHeight: 240,
    imageBottomPadding: 48,
    textWidth: 400,
    titleStyle: .headlineM,
    descriptionStyle: .bodyL,
    shareTopPadding: 32,
    buttonSize: 48
  )
  #endif
}

fileprivate enum URLs {
  static let ghostery = URL(string: "https://www.ghostery.com/ghostery-ad-blocker")!

  // Facebook and LinkedIn share only links, shown with the image and the
  // title of the page, and the user adds their own comment
  static let facebook = shareURL("https://www.facebook.com/sharer/sharer.php", ["u": ghostery.absoluteString])
  static let x = shareURL("https://x.com/intent/post", ["text": Strings.message, "url": ghostery.absoluteString])
  static let linkedin = shareURL("https://www.linkedin.com/sharing/share-offsite/", ["url": ghostery.absoluteString])
  #if os(macOS)
  static let email = shareURL("mailto:", ["subject": Strings.emailSubject, "body": Strings.messageWithLink])
  #endif

  private static func shareURL(_ base: String, _ query: KeyValuePairs<String, String>) -> URL {
    var components = URLComponents(string: base)!
    components.queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) }
    // Left as is by the components, but read as a space by servers
    components.percentEncodedQuery = components.percentEncodedQuery?.replacingOccurrences(of: "+", with: "%2B")
    return components.url!
  }
}

struct SpreadTheWordDialog: View {
  var onClose: () -> Void

  @CurrentLayout private var layout: SpreadTheWordLayout
  @Environment(\.openURL) private var openURL
  @State private var copyConfirmation = CopyConfirmation()

  var body: some View {
    let layout = self.layout

    AppDialog(width: layout.width, onClose: onClose) {
      content(layout)
    }
  }

  private func content(_ layout: SpreadTheWordLayout) -> some View {
    VStack(spacing: 0) {
      Image(.shareHeader)
        .resizable()
        .accessibilityHidden(true)
        .scaledToFit()
        .frame(width: layout.imageWidth, height: layout.imageHeight)
        .padding(.bottom, layout.imageBottomPadding)

      VStack(spacing: Constants.textSpacing) {
        Text(Strings.title)
          .textStyle(layout.titleStyle)
          .foregroundColor(Colors.foregroundPrimary)
          .accessibilityAddTraits(.isHeader)
        Text(Strings.description)
          .textStyle(layout.descriptionStyle)
          .foregroundColor(Colors.foregroundSecondary)
      }
      .multilineTextAlignment(.center)
      .frame(maxWidth: layout.textWidth)
      .fixedSize(horizontal: false, vertical: true)

      VStack(spacing: Constants.shareSpacing) {
        Text(Strings.share)
          .textStyle(.labelM)
          .foregroundColor(Colors.foregroundPrimary)
        HStack(spacing: Constants.buttonsSpacing) {
          shareButton(.shareFacebook, label: Strings.shareOnFacebook, layout: layout) { openURL(URLs.facebook) }
          shareButton(.shareX, label: Strings.shareOnX, layout: layout) { openURL(URLs.x) }
          shareButton(.shareLinkedin, label: Strings.shareOnLinkedin, layout: layout) { openURL(URLs.linkedin) }
          shareButton(copyConfirmation.isShown ? .shareCopied : .shareCopy, label: Strings.copy, layout: layout) {
            copyConfirmation.copy(Strings.messageWithLink)
          }
          .overlay(alignment: .top) {
            if copyConfirmation.isShown {
              copiedTooltip
                .fixedSize()
                // Grows upwards from the top of the button
                .frame(height: 0, alignment: .bottom)
                .offset(y: -Constants.tooltipSpacing)
                .transition(.opacity)
            }
          }
          #if os(macOS)
          shareButton(.shareMail, label: Strings.shareByEmail, layout: layout) { openURL(URLs.email) }
          #else
          // The other ways to share of the device, like Messages or Mail.
          // The link is part of the text, as Mail puts a shared link above
          // the message.
          ShareLink(item: Strings.messageWithLink, subject: Text(Strings.emailSubject)) {
            Image(.shareSystem)
              .accessibilityHidden(true)
              .frame(width: Constants.buttonIconSize, height: Constants.buttonIconSize)
          }
          .buttonStyle(AppButtonStyle(kind: .secondaryGray, size: .square(layout.buttonSize)))
          .accessibilityLabel(Strings.shareMore)
          #endif
        }
      }
      .padding(.top, layout.shareTopPadding)
    }
    .padding(.top, layout.topPadding)
    .padding(.bottom, layout.bottomPadding)
    .frame(maxWidth: .infinity)
  }

  private func shareButton(_ icon: ImageResource, label: String, layout: SpreadTheWordLayout, action: @escaping () -> Void) -> some View {
    Button(action: action) {
      Image(icon)
        .accessibilityHidden(true)
        .frame(width: Constants.buttonIconSize, height: Constants.buttonIconSize)
    }
    .buttonStyle(AppButtonStyle(kind: .secondaryGray, size: .square(layout.buttonSize)))
    .help(label)
    .accessibilityLabel(label)
  }

  private var copiedTooltip: some View {
    let shape = RoundedRectangle(cornerRadius: Constants.tooltipCornerRadius)

    return Text(CopyConfirmation.message)
      .textStyle(.labelS)
      .foregroundColor(Colors.foregroundPrimary)
      .padding(.horizontal, Constants.tooltipHorizontalPadding)
      .padding(.vertical, Constants.tooltipVerticalPadding)
      .background(
        shape
          .fill(Colors.bgPrimary)
          .shadow(color: Constants.tooltipShadowColor, radius: Constants.tooltipShadowRadius, y: Constants.tooltipShadowY)
      )
      .overlay(shape.strokeBorder(Colors.borderPrimary, lineWidth: Constants.tooltipBorderLineWidth))
      // Announced instead
      .accessibilityHidden(true)
  }
}

#Preview {
  SpreadTheWordDialog(onClose: {})
    .padding(40)
}
