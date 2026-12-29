// Life Archive Photos: the small Mac app that reads Photos for the archive's server, which macOS does not let into the
// library itself. The server launches it (modules/photos/server/helper.ts) as an app of its own, so that macOS asks its
// owner once whether it may read Photos, and remembers.
//
//   <ticket>   claims the ticket's order from the archive's server and does it:
//              - a load: a copy of the library's database (an instant clone) into the folder the server made for it,
//                then the small pictures the server asks for, a batch at a time, read through PhotoKit as Photos keeps
//                them on this Mac (nothing is asked of iCloud), until the server says the load is done;
//              - a photo at full size, no bigger than the order says, as a JPEG;
//              - or the test, a picture it draws itself, touching no library
//
// It is given a ticket and nothing else: what to read, and where it goes, are the server's to say, not the launcher's.
// It speaks to one address only, the archive's server on this Mac, which its build wrote into its Info.plist
// (LifeArchiveDeliver), sealed by its signature: a program that launches it cannot point it anywhere else, and a ticket
// the server did not make is refused there, so nothing is read. What it hands over goes there alone, by POST. It
// follows no redirect and keeps nothing; the one file it writes is a load's copy of the database, into the folder the
// order names, which must be its owner's alone and empty. Photos serves a photo at full size from this Mac when it has
// it, and fetches it from iCloud when it has only a small version.

import AppKit
import Photos

let arguments = Array(CommandLine.arguments.dropFirst())

/** The archive's server's address for this app, as the build sealed it in: plain http to this Mac's loopback, and nothing else. */
func server() -> URL? {
  guard let said = Bundle.main.object(forInfoDictionaryKey: "LifeArchiveDeliver") as? String,
        let url = URL(string: said), url.scheme == "http", url.host == "127.0.0.1", url.port != nil,
        url.user == nil, url.password == nil, url.query == nil, url.fragment == nil else { return nil }
  return url
}

/** A ticket as the server makes them: 48 hex digits. */
func isTicket(_ said: String) -> Bool {
  said.count == 48 && said.allSatisfy { $0.isHexDigit && !$0.isUppercase }
}

/** Refuses every redirect: what is sent goes to the address it was sent to, or nowhere. */
final class NoRedirects: NSObject, URLSessionTaskDelegate {
  func urlSession(_ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse, newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void) {
    completionHandler(nil)
  }
}
let session = URLSession(configuration: .ephemeral, delegate: NoRedirects(), delegateQueue: nil)

/** POSTs `body` to `url`: the answer's status (0 when none came) and its bytes. */
func post(_ url: URL, body: Data, type: String, within seconds: TimeInterval = 30) -> (Int, Data) {
  var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: seconds)
  request.httpMethod = "POST"
  request.setValue(type, forHTTPHeaderField: "Content-Type")
  let done = DispatchSemaphore(value: 0)
  var answer = (0, Data())
  session.uploadTask(with: request, from: body) { data, response, _ in
    answer = ((response as? HTTPURLResponse)?.statusCode ?? 0, data ?? Data())
    done.signal()
  }.resume()
  done.wait()
  return answer
}

/** The address of `ticket` under the server's, with `tail` after it and `query` on it. */
func address(_ base: URL, _ ticket: String, _ tail: String? = nil, _ query: [URLQueryItem] = []) -> URL? {
  var url = base.appendingPathComponent(ticket)
  if let tail = tail { url = url.appendingPathComponent(tail) }
  guard var parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
  if !query.isEmpty { parts.queryItems = query }
  return parts.url
}

/** Hands `bytes` over on the ticket, saying whether Photos lets this app in, and ends. */
func deliver(_ base: URL, _ ticket: String, _ bytes: Data, permission: String) -> Never {
  guard let url = address(base, ticket, nil, [URLQueryItem(name: "permission", value: permission)]) else { exit(70) }
  _ = post(url, body: bytes, type: "image/jpeg")
  exit(0)
}

/** Tells the server, on the ticket, why there is no picture, and ends. */
func fail(_ base: URL, _ ticket: String, _ why: String) -> Never {
  if let url = address(base, ticket, nil, [URLQueryItem(name: "error", value: why)]) { _ = post(url, body: Data(), type: "text/plain") }
  exit(1)
}

func jpeg(_ image: CGImage, quality: Double = 0.9) -> Data? {
  NSBitmapImageRep(cgImage: image).representation(using: .jpeg, properties: [.compressionFactor: quality])
}

func word(_ status: PHAuthorizationStatus) -> String {
  switch status {
  case .authorized: return "allowed"
  case .limited: return "allowed for some photos"
  case .denied: return "refused"
  case .restricted: return "restricted on this Mac"
  case .notDetermined: return "not asked yet"
  @unknown default: return "unknown"
  }
}

/** Whether this app may read Photos; with `asking`, macOS asks its owner the first time, waited on for `within` seconds at most (nil while unanswered). */
func permission(asking: Bool, within seconds: Double = .infinity) -> PHAuthorizationStatus? {
  var status = PHPhotoLibrary.authorizationStatus(for: .readWrite)
  if status == .notDetermined && asking {
    let done = DispatchSemaphore(value: 0)
    PHPhotoLibrary.requestAuthorization(for: .readWrite) { answer in
      status = answer
      done.signal()
    }
    if seconds.isInfinite { done.wait() } else if done.wait(timeout: .now() + seconds) == .timedOut { return nil }
  }
  return status
}

/** What to click when Photos does not let this app in. */
func refusal(_ status: PHAuthorizationStatus) -> String {
  "Photos is \(word(status)) for Life Archive Photos: in System Settings, open Privacy & Security, then Photos, and allow Life Archive Photos"
}

func fetch(_ id: String, edge: CGFloat, _ base: URL, _ ticket: String) -> Never {
  let status = permission(asking: true)!
  guard status == .authorized || status == .limited else { fail(base, ticket, refusal(status)) }
  guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [id], options: nil).firstObject else {
    fail(base, ticket, "Photos has no photo with that id any more")
  }
  let longer = CGFloat(max(asset.pixelWidth, asset.pixelHeight, 1)), scale = min(1, edge / longer)
  let size = CGSize(width: CGFloat(asset.pixelWidth) * scale, height: CGFloat(asset.pixelHeight) * scale)
  let options = PHImageRequestOptions()
  options.isNetworkAccessAllowed = true
  options.deliveryMode = .highQualityFormat
  options.resizeMode = .exact
  options.version = .current
  options.isSynchronous = true
  var picture: Data? = nil
  var why = "Photos gave no picture"
  PHImageManager.default().requestImage(for: asset, targetSize: size, contentMode: .aspectFit, options: options) { image, info in
    if let drawn = image?.cgImage(forProposedRect: nil, context: nil, hints: nil) {
      picture = jpeg(drawn)
    } else if let error = info?[PHImageErrorKey] as? Error {
      why = error.localizedDescription
    }
  }
  guard let bytes = picture else { fail(base, ticket, why) }
  deliver(base, ticket, bytes, permission: word(status))
}

func selftest(_ base: URL, _ ticket: String) -> Never {
  let space = CGColorSpaceCreateDeviceRGB()
  guard let context = CGContext(data: nil, width: 64, height: 48, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue) else { fail(base, ticket, "no drawing context") }
  context.setFillColor(CGColor(red: 0.08, green: 0.5, blue: 0.24, alpha: 1))
  context.fill(CGRect(x: 0, y: 0, width: 64, height: 48))
  guard let image = context.makeImage(), let bytes = jpeg(image) else { fail(base, ticket, "the test picture could not be drawn") }
  deliver(base, ticket, bytes, permission: word(permission(asking: false)!))
}

// ---- A load ------------------------------------------------------------------------------------------------------

/** A photo as PhotoKit names it, as the server asks for it: its id in the library (36 characters) and "/L0/001". */
func isPhotoId(_ said: String) -> Bool {
  let parts = said.split(separator: "/", omittingEmptySubsequences: false)
  return parts.count == 3 && parts[1] == "L0" && parts[2] == "001" && parts[0].count == 36
    && parts[0].allSatisfy { ($0.isHexDigit && !$0.isLowercase) || $0 == "-" }
}

/**
 * A load's order, or nil when it is not one this app does: a Photos library named by its whole path (a folder ending in
 * ".photoslibrary", with no ".." in it), and for the copy of its database a folder that is its owner's alone (0700, not
 * a link) and empty.
 */
func loadOrder(_ order: [String: Any]) -> (library: String, into: String, edge: CGFloat)? {
  guard let library = order["library"] as? String, let into = order["into"] as? String, let edge = order["edge"] as? Double, edge > 0, edge <= 1024,
        library.hasPrefix("/"), library.hasSuffix(".photoslibrary"), (library as NSString).standardizingPath == library,
        into.hasPrefix("/"), (into as NSString).standardizingPath == into else { return nil }
  var info = stat()
  guard lstat(into, &info) == 0, (info.st_mode & S_IFMT) == S_IFDIR, info.st_uid == getuid(), (info.st_mode & 0o077) == 0,
        let inside = try? FileManager.default.contentsOfDirectory(atPath: into), inside.isEmpty else { return nil }
  return (library, into, CGFloat(edge))
}

/** Hands `body` over as the load's next step: the photos the server asks for next, or nil once it says the load is done. Ends when the server says anything else. */
func step(_ base: URL, _ ticket: String, _ body: Data) -> [String]? {
  guard let url = address(base, ticket, "next") else { exit(70) }
  let (status, answer) = post(url, body: body, type: "application/octet-stream", within: 300)
  // The server said why it stopped (or stopped answering): there is nothing more to do.
  guard status == 200, let said = (try? JSONSerialization.jsonObject(with: answer)) as? [String: Any] else { exit(1) }
  if said["done"] as? Bool == true { return nil }
  guard let ids = said["read"] as? [String], !ids.isEmpty, ids.count <= 512, ids.allSatisfy(isPhotoId) else { exit(65) }
  return ids
}

/**
 * The small pictures of `ids`, as Photos keeps them on this Mac, each no bigger than `edge` on its longer side: for each
 * in order, its length (4 bytes) and its JPEG, or a length of 0 when Photos has none of it here. Nothing is asked of
 * iCloud.
 */
func smallPictures(_ ids: [String], edge: CGFloat) -> Data {
  var byId: [String: PHAsset] = [:]
  PHAsset.fetchAssets(withLocalIdentifiers: ids, options: nil).enumerateObjects { asset, _, _ in byId[asset.localIdentifier] = asset }
  let options = PHImageRequestOptions()
  options.isNetworkAccessAllowed = false
  options.deliveryMode = .highQualityFormat
  options.resizeMode = .fast
  options.version = .current
  options.isSynchronous = true
  var made = [Data?](repeating: nil, count: ids.count)
  let lock = NSLock()
  DispatchQueue.concurrentPerform(iterations: ids.count) { i in
    guard let asset = byId[ids[i]] else { return }
    autoreleasepool {
      _ = PHImageManager.default().requestImage(for: asset, targetSize: CGSize(width: edge, height: edge), contentMode: .aspectFit, options: options) { image, _ in
        guard let drawn = image?.cgImage(forProposedRect: nil, context: nil, hints: nil), let bytes = jpeg(drawn, quality: 0.8) else { return }
        lock.lock(); made[i] = bytes; lock.unlock()
      }
    }
  }
  var body = Data()
  for one in made {
    var length = UInt32(one?.count ?? 0).bigEndian
    body.append(Data(bytes: &length, count: 4))
    if let one = one { body.append(one) }
  }
  return body
}

func load(_ library: String, into: String, edge: CGFloat, _ base: URL, _ ticket: String) -> Never {
  var status = permission(asking: false)!
  if status == .notDetermined {
    // macOS is to ask its owner: the server says so on the page while it waits.
    if let asking = address(base, ticket, "asking") { _ = post(asking, body: Data(), type: "text/plain") }
    guard let answered = permission(asking: true, within: 8 * 60) else {
      fail(base, ticket, "macOS asked whether Life Archive Photos may read Photos, and nobody answered: click Allow when it asks again")
    }
    status = answered
  }
  guard status == .authorized else { fail(base, ticket, refusal(status)) }
  // The copy of the database: a clone on the same disk (a copy elsewhere), with the two side files holding its latest changes.
  let database = library + "/database/Photos.sqlite", copy = into + "/Photos.sqlite"
  if copyfile(database, copy, nil, copyfile_flags_t(COPYFILE_CLONE)) != 0 {
    let why = errno
    fail(base, ticket, why == ENOENT
      ? "there is no Photos library at \(library) (the settings' photos.library names another)"
      : "macOS did not let Life Archive Photos read the Photos library's database (\(String(cString: strerror(why))))")
  }
  for side in ["-wal", "-shm"] { _ = copyfile(database + side, copy + side, nil, copyfile_flags_t(COPYFILE_CLONE)) }
  var asked = step(base, ticket, Data())
  while let ids = asked { asked = step(base, ticket, smallPictures(ids, edge: edge)) }
  exit(0)
}

// The work runs beside the app's own loop, which macOS needs for its question about Photos. Every refusal below ends
// before Photos is touched: no ticket, a ticket of the wrong shape, an app built with no address, a ticket the server
// did not make (or one already claimed), an order it does not know, or a load's order naming what a load may not
// touch.
DispatchQueue.global(qos: .userInitiated).async {
  guard arguments.count == 1, let ticket = arguments.first, isTicket(ticket), let base = server() else { exit(64) }
  guard let claim = address(base, ticket, "claim") else { exit(64) }
  let (status, body) = post(claim, body: Data(), type: "text/plain")
  guard status == 200, let order = (try? JSONSerialization.jsonObject(with: body)) as? [String: Any], let task = order["task"] as? String else { exit(65) }
  switch task {
  case "fetch":
    guard let photo = order["photo"] as? String, let edge = order["edge"] as? Double, edge > 0 else { exit(65) }
    fetch(photo, edge: CGFloat(edge), base, ticket)
  case "test":
    selftest(base, ticket)
  case "load":
    guard let (library, into, edge) = loadOrder(order) else { exit(65) }
    load(library, into: into, edge: edge, base, ticket)
  default:
    exit(65)
  }
}
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
app.run()
