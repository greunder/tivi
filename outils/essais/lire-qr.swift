// Lit le QR code d'une image, comme l'appareil photo d'un téléphone (macOS) : swift lire-qr.swift image.png
import CoreImage
import Foundation
let image = CIImage(contentsOf: URL(fileURLWithPath: CommandLine.arguments[1]))!
let lecteur = CIDetector(ofType: CIDetectorTypeQRCode, context: nil, options: [CIDetectorAccuracy: CIDetectorAccuracyHigh])!
for trouve in lecteur.features(in: image) { print((trouve as! CIQRCodeFeature).messageString ?? "") }
