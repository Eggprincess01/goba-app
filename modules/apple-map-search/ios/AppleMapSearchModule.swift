import ExpoModulesCore
import MapKit

public final class AppleMapSearchModule: Module {
  private var activeSearch: MKLocalSearch?

  public func definition() -> ModuleDefinition {
    Name("AppleMapSearch")

    AsyncFunction("searchPlaces") { (query: String, lat: Double, lon: Double, promise: Promise) in
      let trimmed = query.trimmingCharacters(in: .whitespacesAndNewlines)
      if trimmed.isEmpty {
        promise.resolve([])
        return
      }

      DispatchQueue.main.async { [weak self] in
        self?.activeSearch?.cancel()

        let request = MKLocalSearch.Request()
        request.naturalLanguageQuery = trimmed
        request.region = MKCoordinateRegion(
          center: CLLocationCoordinate2D(latitude: lat, longitude: lon),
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
  }
}
