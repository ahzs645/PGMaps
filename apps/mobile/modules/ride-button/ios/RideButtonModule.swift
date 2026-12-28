import ExpoModulesCore
import UIKit

public final class RideButtonModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PGMapsRideButton")
    View(RideButtonView.self) {
      Events("onPhase")
      Prop("symbol") { (view: RideButtonView, value: String) in view.symbol = value }
      Prop("caption") { (view: RideButtonView, value: String) in view.caption = value }
      Prop("spokenLabel") { (view: RideButtonView, value: String) in view.button.accessibilityLabel = value }
      Prop("identifier") { (view: RideButtonView, value: String) in view.button.accessibilityIdentifier = value }
      Prop("prominent") { (view: RideButtonView, value: Bool) in view.prominent = value }
      Prop("hold") { (view: RideButtonView, value: Bool) in view.hold = value }
      Prop("accent") { (view: RideButtonView, value: UIColor) in view.tintColor = value }
      Prop("meter") { (view: RideButtonView, value: Double) in view.updateMeter(value) }
    }
  }
}

private final class HoldButton: UIButton {
  var activateHold: (() -> Void)?

  override func accessibilityActivate() -> Bool {
    guard let activateHold else { return super.accessibilityActivate() }
    activateHold()
    return true
  }
}

private final class RideButtonView: ExpoView {
  let onPhase = EventDispatcher()
  let button = HoldButton(frame: .zero)
  private let progress = UIProgressView(progressViewStyle: .default)
  var symbol = "" { didSet { configure() } }
  var caption = "" { didSet { configure() } }
  var prominent = false { didSet { configure() } }
  var hold = false {
    didSet {
      if hold {
        button.activateHold = { [weak self] in
          self?.down()
          self?.releaseHold()
        }
      } else {
        button.activateHold = nil
      }
    }
  }
  private var trackingHold = false

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    // Each thumb can keep tracking while another finger steers in WKWebView.
    button.isExclusiveTouch = false
    button.addTarget(self, action: #selector(down), for: .touchDown)
    button.addTarget(self, action: #selector(releaseHold), for: [.touchUpInside, .touchUpOutside])
    button.addTarget(self, action: #selector(cancelHold), for: .touchCancel)
    button.addTarget(self, action: #selector(activate), for: .primaryActionTriggered)
    progress.isUserInteractionEnabled = false
    progress.isAccessibilityElement = false
    progress.isHidden = true
    addSubview(button)
    addSubview(progress)
    button.translatesAutoresizingMaskIntoConstraints = false
    progress.translatesAutoresizingMaskIntoConstraints = false
    NSLayoutConstraint.activate([
      button.topAnchor.constraint(equalTo: topAnchor),
      button.bottomAnchor.constraint(equalTo: bottomAnchor),
      button.leadingAnchor.constraint(equalTo: leadingAnchor),
      button.trailingAnchor.constraint(equalTo: trailingAnchor),
      progress.centerXAnchor.constraint(equalTo: centerXAnchor),
      progress.widthAnchor.constraint(equalTo: widthAnchor, multiplier: 0.45),
      progress.bottomAnchor.constraint(equalTo: bottomAnchor, constant: -10),
    ])
    configure()
  }

  private func configure() {
    var config = UIButton.Configuration.filled()
    if !prominent {
      config.baseBackgroundColor = .secondarySystemBackground
      config.baseForegroundColor = .label
    }
    #if compiler(>=6.2)
    if #available(iOS 26.0, *) {
      config = prominent ? .prominentGlass() : .glass()
    }
    #endif
    config.cornerStyle = .capsule
    config.contentInsets = NSDirectionalEdgeInsets(top: 3, leading: 3, bottom: 3, trailing: 3)
    config.image = symbol.isEmpty ? nil : UIImage(systemName: symbol)
    config.preferredSymbolConfigurationForImage = UIImage.SymbolConfiguration(pointSize: caption.isEmpty ? 19 : 16, weight: .semibold)
    config.imagePlacement = .top
    config.imagePadding = 2
    if !caption.isEmpty {
      config.title = caption
      config.titleTextAttributesTransformer = UIConfigurationTextAttributesTransformer { attributes in
        var result = attributes
        result.font = .preferredFont(forTextStyle: .caption1)
        return result
      }
    }
    button.configuration = config
    button.titleLabel?.adjustsFontSizeToFitWidth = true
    button.titleLabel?.minimumScaleFactor = 0.75
    progress.progressTintColor = prominent ? .white : tintColor
  }

  func updateMeter(_ percent: Double) {
    progress.isHidden = percent < 0
    progress.progress = Float(percent / 100)
    button.accessibilityValue = percent < 0 ? nil : "\(Int(percent))%"
  }

  @objc private func down() {
    guard hold && !trackingHold else { return }
    trackingHold = true
    onPhase(["phase": "down"])
  }

  @objc private func releaseHold() { endHold("up") }
  @objc private func cancelHold() { endHold("cancel") }

  private func endHold(_ phase: String) {
    guard trackingHold else { return }
    trackingHold = false
    onPhase(["phase": phase])
  }

  @objc private func activate() {
    if !hold { onPhase(["phase": "tap"]) }
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    if window == nil { cancelHold() }
  }
}
