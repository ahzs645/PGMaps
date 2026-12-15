import ExpoModulesCore
import UIKit

public final class MapTabsModule: Module {
  public func definition() -> ModuleDefinition {
    Name("PGMapsMapTabs")

    View(MapTabsView.self) {
      Events("onSelectionChange")
      Prop("tabs") { (view: MapTabsView, tabs: [[String: String]]) in view.tabs = tabs }
      Prop("selectedTab") { (view: MapTabsView, id: String) in view.selectedTab = id }
      Prop("selectedColor") { (view: MapTabsView, color: UIColor) in view.bar.tintColor = color }
      Prop("dark") { (view: MapTabsView, dark: Bool) in view.overrideUserInterfaceStyle = dark ? .dark : .light }
    }
  }
}

private final class MapTabBar: UITabBar {
  override func safeAreaInsetsDidChange() {
    super.safeAreaInsetsDidChange()
    invalidateIntrinsicContentSize()
  }
}

private final class MapTabsView: ExpoView, UITabBarDelegate {
  let onSelectionChange = EventDispatcher()
  let bar = MapTabBar()
  var selectedTab = "" { didSet { syncSelection() } }
  var tabs: [[String: String]] = [] {
    didSet {
      guard tabs != oldValue else { return }
      bar.items = tabs.enumerated().map { index, tab in
        let symbol = tab["ios"] ?? "circle"
        let item = UITabBarItem(title: nil, image: UIImage(systemName: symbol), tag: index)
        item.selectedImage = UIImage(systemName: symbol + ".fill")
        item.accessibilityLabel = tab["title"]
        item.accessibilityIdentifier = tab["id"].map { "map-tab-" + $0 }
        return item
      }
      syncSelection()
    }
  }

  required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    bar.delegate = self
    bar.itemPositioning = .fill
    if #available(iOS 17.0, *) {
      bar.traitOverrides.horizontalSizeClass = .compact
    }
    bar.translatesAutoresizingMaskIntoConstraints = false
    addSubview(bar)
    NSLayoutConstraint.activate([
      bar.bottomAnchor.constraint(equalTo: bottomAnchor),
      bar.leadingAnchor.constraint(equalTo: leadingAnchor),
      bar.trailingAnchor.constraint(equalTo: trailingAnchor),
    ])
  }

  // The transparent space above the floating bar belongs to the map or list.
  override func hitTest(_ point: CGPoint, with event: UIEvent?) -> UIView? {
    bar.hitTest(convert(point, to: bar), with: event)
  }

  override func didMoveToWindow() {
    super.didMoveToWindow()
    syncSelection()
  }

  private func syncSelection() {
    guard let index = tabs.firstIndex(where: { $0["id"] == selectedTab }),
          let item = bar.items?[index], bar.selectedItem !== item else { return }
    bar.selectedItem = item
  }

  func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
    guard tabs.indices.contains(item.tag), let id = tabs[item.tag]["id"] else { return }
    onSelectionChange(["tab": id])
  }
}
