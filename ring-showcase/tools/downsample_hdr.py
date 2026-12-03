"""Create a small Radiance HDR environment map for mobile rendering."""

import argparse
import re
from pathlib import Path

import numpy as np


def read_header(stream):
    header = bytearray()
    while not header.endswith(b"\n\n"):
        byte = stream.read(1)
        if not byte:
            raise ValueError("Incomplete Radiance header")
        header.extend(byte)
    dimensions = stream.readline().decode("ascii").strip()
    match = re.fullmatch(r"-Y (\d+) \+X (\d+)", dimensions)
    if not match:
        raise ValueError(f"Unsupported HDR orientation: {dimensions}")
    return int(match.group(1)), int(match.group(2))


def read_scanline(stream, width):
    marker = stream.read(4)
    if len(marker) != 4 or marker[:2] != b"\x02\x02" or marker[2] * 256 + marker[3] != width:
        raise ValueError("Expected Radiance RLE scanline")
    scanline = np.empty((width, 4), dtype=np.uint8)
    for channel in range(4):
        column = 0
        while column < width:
            packet = stream.read(1)
            if not packet:
                raise ValueError("Incomplete Radiance scanline")
            count = packet[0]
            if count > 128:
                length = count - 128
                value = stream.read(1)
                scanline[column:column + length, channel] = value[0]
            else:
                length = count
                values = stream.read(length)
                if len(values) != length:
                    raise ValueError("Incomplete Radiance literal packet")
                scanline[column:column + length, channel] = np.frombuffer(values, dtype=np.uint8)
            column += length
    return scanline


def encode_scanline(scanline):
    width = len(scanline)
    result = bytearray((2, 2, width >> 8, width & 255))
    for channel in range(4):
        values = scanline[:, channel]
        for start in range(0, width, 128):
            chunk = values[start:start + 128]
            result.append(len(chunk))
            result.extend(chunk.tobytes())
    return result


def downsample(source, destination, factor=4):
    with source.open("rb") as stream:
        height, width = read_header(stream)
        if width % factor or height % factor:
            raise ValueError("HDR dimensions must divide evenly by the downsample factor")
        output_width, output_height = width // factor, height // factor
        with destination.open("wb") as output:
            output.write(f"#?RADIANCE\nFORMAT=32-bit_rle_rgbe\n\n-Y {output_height} +X {output_width}\n".encode("ascii"))
            for _ in range(output_height):
                scanlines = np.stack([read_scanline(stream, width) for _ in range(factor)])
                exponents = scanlines[:, :, 3].astype(np.int32)
                scale = np.exp2(exponents.astype(np.float32) - 136)
                rgb = scanlines[:, :, :3].astype(np.float32) * scale[:, :, None]
                rgb = rgb.reshape(factor, output_width, factor, 3).mean(axis=(0, 2))
                maximum = rgb.max(axis=1)
                mantissa, exponent = np.frexp(maximum)
                encoded = np.zeros((output_width, 4), dtype=np.uint8)
                nonzero = maximum > 1e-32
                encoded[nonzero, :3] = np.clip(
                    rgb[nonzero] * (mantissa[nonzero] * 256 / maximum[nonzero])[:, None],
                    0, 255,
                ).astype(np.uint8)
                encoded[nonzero, 3] = np.clip(exponent[nonzero] + 128, 0, 255)
                output.write(encode_scanline(encoded))


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("source", type=Path)
    parser.add_argument("destination", type=Path)
    args = parser.parse_args()
    downsample(args.source, args.destination)
