// Saves an app's icon as macOS draws it, which can differ from the icon file.
// Use it after changing the icon and building the app:
//   swift scripts/mac-icon.swift src-tauri/target/release/bundle/macos/tododay.app /tmp/icon
// makes /tmp/icon-128.png, /tmp/icon-32.png and so on.
import AppKit

let app = URL(fileURLWithPath: CommandLine.arguments[1]).path
let output = CommandLine.arguments[2]
let icon = NSWorkspace.shared.icon(forFile: app)

for size in [512, 128, 64, 32, 16] {
  let picture = NSBitmapImageRep(
    bitmapDataPlanes: nil, pixelsWide: size, pixelsHigh: size, bitsPerSample: 8,
    samplesPerPixel: 4, hasAlpha: true, isPlanar: false,
    colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0)!
  NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: picture)
  icon.draw(in: NSRect(x: 0, y: 0, width: size, height: size))
  let png = picture.representation(using: .png, properties: [:])!
  try! png.write(to: URL(fileURLWithPath: "\(output)-\(size).png"))
}
