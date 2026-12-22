import 'dart:typed_data';

/// Pixel size of a JPEG, read from its frame header without decoding it.
/// Null when [bytes] is not a readable JPEG.
({int width, int height})? jpegSize(Uint8List bytes) {
  if (bytes.length < 4 || bytes[0] != 0xFF || bytes[1] != 0xD8) return null;
  var i = 2;
  while (i + 9 < bytes.length) {
    if (bytes[i] != 0xFF) return null;
    final marker = bytes[i + 1];
    if (marker == 0xFF) {
      i++;
      continue;
    }
    final isFrame = marker >= 0xC0 && marker <= 0xCF && marker != 0xC4 && marker != 0xC8 && marker != 0xCC;
    if (isFrame) {
      return (width: bytes[i + 7] << 8 | bytes[i + 8], height: bytes[i + 5] << 8 | bytes[i + 6]);
    }
    final length = bytes[i + 2] << 8 | bytes[i + 3];
    if (length < 2) return null;
    i += 2 + length;
  }
  return null;
}
