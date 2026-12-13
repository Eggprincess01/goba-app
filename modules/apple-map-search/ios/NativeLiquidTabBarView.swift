import UIKit
import ExpoModulesCore

public final class NativeLiquidTabBarView: ExpoView, UITabBarDelegate {
  public let onTabSelect = EventDispatcher()
  private let tabBar = UITabBar()
  private var itemKeys: [String] = []
  private var currentSelectedIndex: Int = 0

  public required init(appContext: AppContext? = nil) {
    super.init(appContext: appContext)
    clipsToBounds = false
    backgroundColor = .clear
    tabBar.delegate = self
    tabBar.isTranslucent = true
    tabBar.backgroundColor = .clear
    tabBar.tintColor = UIColor(red: 219.0 / 255.0, green: 39.0 / 255.0, blue: 119.0 / 255.0, alpha: 1.0)
    tabBar.unselectedItemTintColor = UIColor(red: 100.0 / 255.0, green: 116.0 / 255.0, blue: 139.0 / 255.0, alpha: 1.0)
    addSubview(tabBar)
  }

  public override func layoutSubviews() {
    super.layoutSubviews()
    tabBar.frame = bounds
  }

  public func setItems(_ rawItems: [[String: Any]]) {
    var items: [UITabBarItem] = []
    var keys: [String] = []
    for (idx, raw) in rawItems.enumerated() {
      let key = (raw["key"] as? String) ?? "\(idx)"
      let title = (raw["title"] as? String) ?? ""
      let sfSymbol = (raw["sfSymbol"] as? String) ?? "circle"
      let selectedSymbol = (raw["selectedSfSymbol"] as? String) ?? sfSymbol
      let img = UIImage(systemName: sfSymbol)
      let selImg = UIImage(systemName: selectedSymbol) ?? img
      let item = UITabBarItem(title: title, image: img, selectedImage: selImg)
      item.tag = idx
      items.append(item)
      keys.append(key)
    }
    itemKeys = keys
    tabBar.setItems(items, animated: false)
    applySelectedIndex()
  }

  public func setSelectedIndex(_ idx: Int) {
    currentSelectedIndex = idx
    applySelectedIndex()
  }

  private func applySelectedIndex() {
    guard let items = tabBar.items, currentSelectedIndex >= 0, currentSelectedIndex < items.count else {
      return
    }
    if tabBar.selectedItem !== items[currentSelectedIndex] {
      tabBar.selectedItem = items[currentSelectedIndex]
    }
  }

  public func tabBar(_ tabBar: UITabBar, didSelect item: UITabBarItem) {
    let idx = item.tag
    currentSelectedIndex = idx
    let key = (idx >= 0 && idx < itemKeys.count) ? itemKeys[idx] : "\(idx)"
    onTabSelect([
      "index": idx,
      "key": key,
    ])
  }
}
