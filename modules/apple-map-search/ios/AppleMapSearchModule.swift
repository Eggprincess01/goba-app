import ExpoModulesCore
import MapKit

public final class AppleMapSearchModule: Module {
  private var activeSearch: MKLocalSearch?
  private var activeDirections: MKDirections?

  private func extractCoords(_ polyline: MKPolyline) -> [[Double]] {
    let count = polyline.pointCount
    guard count > 0 else { return [] }
    let pts = polyline.points()
    var coords: [[Double]] = []
    coords.reserveCapacity(count)
    for i in 0..<count {
      let c = pts[i].coordinate
      if CLLocationCoordinate2DIsValid(c) {
        coords.append([c.longitude, c.latitude])
      }
    }
    return coords
  }

  public func definition() -> ModuleDefinition {
    Name("AppleMapSearch")

    OnDestroy { [weak self] in
      DispatchQueue.main.async {
        self?.activeSearch?.cancel()
        self?.activeDirections?.cancel()
      }
    }

    AsyncFunction("searchPlaces") { (query: String, lat: Double, lon: Double, promise: Promise) in
      let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
      if trimmed.isEmpty {
        promise.resolve([])
        return
      }

      DispatchQueue.main.async { [weak self] in
        self?.activeSearch?.cancel()

        let rawCoord = CLLocationCoordinate2D(latitude: lat, longitude: lon)
        let safeCoord = CLLocationCoordinate2DIsValid(rawCoord)
          ? rawCoord
          : CLLocationCoordinate2D(latitude: 25.0330, longitude: 121.5654)

        let request = MKLocalSearch.Request()
        request.naturalLanguageQuery = trimmed
        request.region = MKCoordinateRegion(
          center: safeCoord,
          span: MKCoordinateSpan(latitudeDelta: 0.35, longitudeDelta: 0.35)
        )
        request.resultTypes = [.pointOfInterest, .address]

        let search = MKLocalSearch(request: request)
        self?.activeSearch = search

        search.start { response, error in
          if error != nil {
            promise.resolve([])
            return
          }
          guard let mapItems = response?.mapItems else {
            promise.resolve([])
            return
          }

          var results: [[String: Any]] = []
          for (idx, item) in mapItems.prefix(15).enumerated() {
            let placemark = item.placemark
            let coord = placemark.coordinate
            if !CLLocationCoordinate2DIsValid(coord) { continue }

            let name = item.name ?? placemark.name ?? trimmed
            let city = placemark.administrativeArea ?? placemark.locality ?? ""
            let district = placemark.subLocality ?? placemark.locality ?? ""
            let street = [placemark.thoroughfare, placemark.subThoroughfare].compactMap { $0 }.joined()
            let fullAddr = [city, district, street].filter { !$0.isEmpty }.joined()
            let category = item.pointOfInterestCategory?.rawValue ?? "place"

            results.append([
              "id": "apple-search-\(idx)-\(String(format: "%.5f", coord.latitude))-\(String(format: "%.5f", coord.longitude))",
              "name": name,
              "address": fullAddr.isEmpty ? (placemark.title ?? "台灣") : fullAddr,
              "city": city,
              "district": district,
              "lat": coord.latitude,
              "lon": coord.longitude,
              "phone": item.phoneNumber ?? "",
              "category": category,
            ])
          }
          promise.resolve(results)
        }
      }
    }

    AsyncFunction("findNearbyPoi") { (lat: Double, lon: Double, radiusM: Double, promise: Promise) in
      let coord = CLLocationCoordinate2D(latitude: lat, longitude: lon)
      guard CLLocationCoordinate2DIsValid(coord) else {
        promise.resolve(nil)
        return
      }
      DispatchQueue.main.async {
        let req = MKLocalPointsOfInterestRequest(center: coord, radius: max(25.0, min(150.0, radiusM)))
        let search = MKLocalSearch(request: req)
        search.start { response, error in
          guard error == nil, let items = response?.mapItems, !items.isEmpty else {
            promise.resolve(nil)
            return
          }
          let tapLoc = CLLocation(latitude: lat, longitude: lon)
          let sorted = items.sorted { a, b in
            let la = CLLocation(latitude: a.placemark.coordinate.latitude, longitude: a.placemark.coordinate.longitude)
            let lb = CLLocation(latitude: b.placemark.coordinate.latitude, longitude: b.placemark.coordinate.longitude)
            return la.distance(from: tapLoc) < lb.distance(from: tapLoc)
          }
          guard let best = sorted.first else {
            promise.resolve(nil)
            return
          }
          let p = best.placemark
          let d = CLLocation(latitude: p.coordinate.latitude, longitude: p.coordinate.longitude).distance(from: tapLoc)
          if d > max(35.0, radiusM) {
            promise.resolve(nil)
            return
          }
          let city = p.administrativeArea ?? p.locality ?? ""
          let district = p.subLocality ?? p.locality ?? ""
          let street = [p.thoroughfare, p.subThoroughfare].compactMap { $0 }.joined()
          let fullAddr = [city, district, street].filter { !$0.isEmpty }.joined()
          promise.resolve([
            "id": "apple-poi-\(String(format: "%.5f", p.coordinate.latitude))-\(String(format: "%.5f", p.coordinate.longitude))",
            "name": best.name ?? p.name ?? "地標",
            "address": fullAddr.isEmpty ? (p.title ?? "台灣") : fullAddr,
            "city": city,
            "district": district,
            "lat": p.coordinate.latitude,
            "lon": p.coordinate.longitude,
            "phone": best.phoneNumber ?? "",
            "category": best.pointOfInterestCategory?.rawValue ?? "place",
          ])
        }
      }
    }

    AsyncFunction("calculateDirections") { (
      originLat: Double,
      originLon: Double,
      destLat: Double,
      destLon: Double,
      avoidTolls: Bool,
      avoidHighways: Bool,
      promise: Promise
    ) in
      DispatchQueue.main.async { [weak self] in
        self?.activeDirections?.cancel()

        let srcCoord = CLLocationCoordinate2D(latitude: originLat, longitude: originLon)
        let dstCoord = CLLocationCoordinate2D(latitude: destLat, longitude: destLon)
        guard CLLocationCoordinate2DIsValid(srcCoord), CLLocationCoordinate2DIsValid(dstCoord) else {
          promise.resolve(nil)
          return
        }

        let request = MKDirections.Request()
        request.source = MKMapItem(placemark: MKPlacemark(coordinate: srcCoord))
        request.destination = MKMapItem(placemark: MKPlacemark(coordinate: dstCoord))
        request.transportType = .automobile
        request.requestsAlternateRoutes = true
        if #available(iOS 16.0, *) {
          request.tollPreference = avoidTolls ? .avoid : .any
          request.highwayPreference = avoidHighways ? .avoid : .any
        }

        let directions = MKDirections(request: request)
        self?.activeDirections = directions

        directions.calculate { [weak self] response, error in
          guard let self = self, error == nil, let mkRoutes = response?.routes, !mkRoutes.isEmpty else {
            promise.resolve(nil)
            return
          }

          var payloadRoutes: [[String: Any]] = []
          for route in mkRoutes.prefix(3) {
            let coords = self.extractCoords(route.polyline)
            if coords.count < 2 { continue }

            var stepsArr: [[String: Any]] = []
            for step in route.steps {
              let stepCoords = self.extractCoords(step.polyline)
              let firstPt = stepCoords.first ?? coords.first ?? [originLon, originLat]
              stepsArr.append([
                "instructions": step.instructions,
                "distanceMeters": step.distance,
                "coordinate": firstPt,
              ])
            }

            payloadRoutes.append([
              "name": route.name,
              "distanceKm": route.distance / 1000.0,
              "durationSec": route.expectedTravelTime,
              "coordinates": coords,
              "steps": stepsArr,
            ])
          }

          if payloadRoutes.isEmpty {
            promise.resolve(nil)
          } else {
            promise.resolve(["routes": payloadRoutes])
          }
        }
      }
    }

    AsyncFunction("openInAppleMaps") { (destLat: Double, destLon: Double, destName: String, promise: Promise) in
      DispatchQueue.main.async {
        let coord = CLLocationCoordinate2D(latitude: destLat, longitude: destLon)
        guard CLLocationCoordinate2DIsValid(coord) else {
          promise.resolve(false)
          return
        }
        let item = MKMapItem(placemark: MKPlacemark(coordinate: coord))
        item.name = destName.isEmpty ? "目的地" : destName
        let ok = item.openInMaps(launchOptions: [
          MKLaunchOptionsDirectionsModeKey: MKLaunchOptionsDirectionsModeDriving
        ])
        promise.resolve(ok)
      }
    }

    View(NativeLiquidTabBarView.self) {
      Events("onTabSelect")

      Prop("items") { (view: NativeLiquidTabBarView, items: [[String: Any]]) in
        view.setItems(items)
      }

      Prop("selectedIndex") { (view: NativeLiquidTabBarView, index: Int) in
        view.setSelectedIndex(index)
      }
    }
  }
}
