import ExpoModulesCore
import UIKit

public final class ProfileTouchModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PGMapsProfileTouch")
    View(ProfileTouchView.self) {}
  }
}

// A gesture beginning inside the graph belongs to the graph until lift, even
// when the finger drifts vertically. Leave touches and gestures in the chart's
// own web view alone. Ancestor scroll and sheet pans must wait for this recognizer.
private final class ProfileTouchView: ExpoView, UIGestureRecognizerDelegate {
  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    let scrub = UILongPressGestureRecognizer(target: self, action: #selector(keepTouch))
    scrub.minimumPressDuration = 0
    scrub.cancelsTouchesInView = false
    scrub.delaysTouchesBegan = false
    scrub.delaysTouchesEnded = false
    scrub.delegate = self
    addGestureRecognizer(scrub)
  }

  @objc private func keepTouch() {}

  private func ancestorPan(_ other: UIGestureRecognizer) -> Bool {
    guard other is UIPanGestureRecognizer, let parent = other.view else { return false }
    return parent !== self && isDescendant(of: parent)
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                         shouldBeRequiredToFailBy other: UIGestureRecognizer) -> Bool {
    ancestorPan(other)
  }

  func gestureRecognizer(_ gestureRecognizer: UIGestureRecognizer,
                         shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool {
    !ancestorPan(other)
  }
}
